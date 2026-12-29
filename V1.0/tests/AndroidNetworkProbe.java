package app.cloudnotes.personal;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

// Runs the same transport class as the APK, without running an Android VM.
// Use stdin so test session values never appear in the command line.
public final class AndroidNetworkProbe {
    public static void main(String[] args) throws Exception {
        for (String invalid : new String[]{"http://example.org", "file:///tmp", "https://u@example.org", "https://example.org/private", "http://172.32.0.2:4178", "http://192.168.1.1:88888"}) {
            try { SyncTransport.normalize(invalid); throw new AssertionError(invalid); }
            catch (IllegalArgumentException expected) { }
        }
        if (!SyncTransport.normalize("http://192.168.1.19:4178/").equals("http://192.168.1.19:4178"))
            throw new AssertionError();
        BufferedReader reader=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8));
        String session=reader.readLine();
        String body=new String(Base64.getDecoder().decode(reader.readLine()),StandardCharsets.UTF_8);
        SyncTransport.Reply reply=SyncTransport.request(args[0],args[1],body,args.length>2?args[2]:"",session);
        System.out.println(reply.status);
        System.out.println(reply.newSession==null?"-":reply.newSession);
        System.out.print(Base64.getEncoder().encodeToString(reply.json.getBytes(StandardCharsets.UTF_8)));
    }
}
