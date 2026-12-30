package app.cloudnotes.personal;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Only native code handles the session cookie. Android's default TLS checks remain enabled. */
final class SyncTransport {
    private static final Pattern API = Pattern.compile(
        "(?:health|me|auth|code|library|catalog|team|team/live|devices|account|drop|logout|pull\\?after=[0-9]+|save|history/[a-zA-Z0-9_-]+(?:/[0-9]+)?|shares?|revoke|notifications|read/[a-zA-Z0-9_-]+)");
    private static final Pattern SESSION = Pattern.compile("^xy_session=([a-zA-Z0-9_-]*)(?:;|$)");
    static final class Reply {
        final int status;
        final String json;
        final String newSession;
        Reply(int status, String json, String newSession) {
            this.status = status;
            this.json = json;
            this.newSession = newSession;
        }
    }

    static String normalize(String text) {
        URI uri = URI.create(text.trim());
        String scheme = uri.getScheme();
        String host = uri.getHost();
        String path = uri.getRawPath();
        int port = uri.getPort();
        if (host == null || uri.getUserInfo() != null || uri.getRawFragment() != null ||
            uri.getRawQuery() != null || (path != null && !path.isEmpty() && !path.equals("/")) ||
            port == 0 || port > 65535 || !("https".equalsIgnoreCase(scheme) ||
                ("http".equalsIgnoreCase(scheme) && privateAddress(host)))) {
            throw new IllegalArgumentException("Invalid CloudNotes origin");
        }
        return scheme.toLowerCase(Locale.ROOT) + "://" + host.toLowerCase(Locale.ROOT) + (port == -1 ? "" : ":" + port);
    }

    static boolean privateAddress(String host) {
        if (!host.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}")) return false;
        String[] parts = host.split("\\.");
        for (String p : parts) {
            if (Integer.parseInt(p) > 255 || (p.length() > 1 && p.startsWith("0"))) return false;
        }
        int second = Integer.parseInt(parts[1]);
        return host.equals("127.0.0.1") || parts[0].equals("10") || (parts[0].equals("192") && second == 168)
            || (parts[0].equals("172") && second >= 16 && second <= 31);
    }

    static Reply request(String origin, String path, String payload, String account, String session) throws IOException {
        if (!API.matcher(path).matches() || !account.matches("[a-zA-Z0-9_-]{0,100}") ||
                !session.matches("[a-zA-Z0-9_-]{0,100}")) throw new IllegalArgumentException("Invalid request");
        HttpURLConnection c = (HttpURLConnection)new URL(normalize(origin) + "/api/" + path).openConnection();
        try {
            int timeout = path.equals("me") || path.equals("health") ? 4500 : 15000;
            c.setConnectTimeout(timeout);
            c.setReadTimeout(timeout);
            c.setUseCaches(false);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("X-CloudNotes", "1");
            c.setRequestProperty("X-Xuye", "1"); // Older personal servers
            if (!account.isEmpty()) c.setRequestProperty("X-Account",account);
            if (!session.isEmpty()) c.setRequestProperty("Cookie","xy_session="+session);
            if (!payload.isEmpty()) {
                byte[] data = payload.getBytes(StandardCharsets.UTF_8);
                c.setRequestMethod("POST");
                c.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(data.length);
                try (OutputStream out = c.getOutputStream()) { out.write(data); }
            }
            int status = c.getResponseCode();
            if (status >= 300 && status < 400) throw new IOException("Unexpected redirect");
            String mime = c.getContentType();
            if (mime == null || !mime.toLowerCase(Locale.ROOT).startsWith("application/json"))
                throw new IOException("Expected JSON");
            String newSession = null;
            String header = c.getHeaderField("Set-Cookie");
            if (header != null && status == 200 && (path.equals("auth") || path.equals("logout") || path.equals("account"))) {
                Matcher match = SESSION.matcher(header);
                if (match.find()) newSession = match.group(1);
            }
            try (InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream()) {
                if (in == null) throw new IOException("Empty response");
                byte[] buffer = new byte[16384];
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                int count;
                while ((count = in.read(buffer)) != -1) {
                    if (bytes.size() + count > 32*1024*1024) throw new IOException("Response too large");
                    bytes.write(buffer, 0, count);
                }
                return new Reply(status, bytes.toString("UTF-8"), newSession);
            }
        } finally { c.disconnect(); }
    }
}
