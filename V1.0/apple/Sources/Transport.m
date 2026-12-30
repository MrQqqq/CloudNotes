#import "Host.h"

// Permit cleartext only for the same literal private IPv4 addresses as the APK.
static BOOL localAddress(NSString *host) {
    if (!matches(host, @"\\A(?:0|[1-9][0-9]{0,2})(?:\\.(?:0|[1-9][0-9]{0,2})){3}\\z"))
        return NO;
    NSArray *p = [host componentsSeparatedByString:@"."];
    for (NSUInteger i = 0; i < 4; i++)
        if ([p[i] integerValue] > 255)
            return NO;
    NSInteger a = [p[0] integerValue], b = [p[1] integerValue];
    return [host isEqualToString:@"127.0.0.1"] || a == 10 || (a == 192 && b == 168) ||
           (a == 172 && b >= 16 && b <= 31);
}

static NSString *normalize(NSString *input) {
    if (!matches(input, @"(?i)\\Ahttps?://[a-z0-9.-]+(?::[0-9]{1,5})?/?\\z"))
        return nil;
    NSURLComponents *c = [NSURLComponents componentsWithString:input.lowercaseString];
    if (!c.host.length || c.user || c.password || c.fragment || c.query ||
        (c.port && (c.port.integerValue < 1 || c.port.integerValue > 65535)))
        return nil;
    if (![c.scheme isEqualToString:@"https"] && !localAddress(c.host))
        return nil;
    c.path = @"";
    return c.string;
}

@implementation CNTransport
- (instancetype)init {
    if ((self = [super init])) {
        _origin = normalize([[NSUserDefaults standardUserDefaults] stringForKey:@"service"] ?: @"") ?: @"";
        NSURLSessionConfiguration *config = [NSURLSessionConfiguration ephemeralSessionConfiguration];
        config.HTTPShouldSetCookies = NO;
        config.HTTPCookieStorage = nil;
        config.URLCredentialStorage = nil;
        config.URLCache = nil;
        config.timeoutIntervalForResource = 32;
        _session = [NSURLSession sessionWithConfiguration:config
                                                 delegate:self
                                            delegateQueue:[NSOperationQueue mainQueue]];
        NSFileManager *fm = [NSFileManager defaultManager];
        NSURL *support = [[fm URLsForDirectory:NSApplicationSupportDirectory
                                     inDomains:NSUserDomainMask] firstObject];
        NSURL *folder = [support URLByAppendingPathComponent:@"app.cloudnotes.personal" isDirectory:YES];
        if ([fm createDirectoryAtURL:folder
                withIntermediateDirectories:YES
                                 attributes:@{NSFilePosixPermissions : @0700}
                                      error:NULL]) {
            _credentials = [folder URLByAppendingPathComponent:@"session.json"];
        }
    }
    return self;
}

// Keep one host-bound session outside WKWebView. A different scheme or port never inherits it.
- (NSString *)tokenFor:(NSString *)origin {
    NSData *file = self.credentials ? [NSData dataWithContentsOfURL:self.credentials] : nil;
    id entry = file ? [NSJSONSerialization JSONObjectWithData:file options:0 error:NULL] : nil;
    if (![entry isKindOfClass:[NSDictionary class]] || ![origin isEqualToString:text(entry[@"origin"])])
        return @"";
    NSString *token = text(entry[@"token"]);
    return matches(token, @"\\A[a-zA-Z0-9_-]{1,100}\\z") ? token : @"";
}

- (BOOL)save:(NSString *)token origin:(NSString *)origin {
    if (!self.credentials)
        return NO;
    if (!token.length) {
        NSFileManager *fm = [NSFileManager defaultManager];
        return ![fm fileExistsAtPath:self.credentials.path] || [fm removeItemAtURL:self.credentials error:NULL];
    }
    NSData *bytes = [NSJSONSerialization dataWithJSONObject:@{@"origin" : origin, @"token" : token}
                                                    options:0
                                                      error:NULL];
    NSUInteger flags = NSDataWritingAtomic;
#if !CN_MAC
    flags |= NSDataWritingFileProtectionCompleteUntilFirstUserAuthentication;
#endif
    if (![bytes writeToURL:self.credentials options:flags error:NULL])
        return NO;
    return [[NSFileManager defaultManager] setAttributes:@{NSFilePosixPermissions : @0600}
                                            ofItemAtPath:self.credentials.path
                                                   error:NULL];
}

- (void)URLSession:(NSURLSession *)session
                          task:(NSURLSessionTask *)task
    willPerformHTTPRedirection:(NSHTTPURLResponse *)response
                    newRequest:(NSURLRequest *)request
             completionHandler:(void (^)(NSURLRequest *))completion {
    completion(nil);
}

- (void)handle:(NSDictionary *)message reload:(void (^)(void))reload reply:(Reply)reply {
    BOOL connect = [message[@"action"] isEqual:@"connect"];
    NSString *origin = connect ? normalize(text(message[@"origin"])) : self.origin;
    NSString *path = connect ? @"health" : text(message[@"path"]);
    NSString *body = connect ? @"" : text(message[@"payload"]);
    NSString *account = connect ? @"" : text(message[@"account"]);
    if (!origin.length) {
        reply(nil, @"请填写 HTTPS 服务地址，或可信局域网的 HTTP 地址和端口");
        return;
    }
    if (!matches(
            path,
            @"\\A(?:health|me|auth|code|library|catalog|team|team/live|devices|lan|account|drop|logout|pull\\?after=[0-9]+|save|history/[a-zA-Z0-9_-]+(?:/[0-9]+)?|shares?|revoke|notifications|read/[a-zA-Z0-9_-]+)\\z") ||
        (account.length && !matches(account, @"\\A[a-zA-Z0-9_-]{1,100}\\z"))) {
        reply(nil, @"请求参数有误");
        return;
    }
    NSURL *url = [NSURL URLWithString:[NSString stringWithFormat:@"%@/api/%@", origin, path]];
    NSMutableURLRequest *req = [NSMutableURLRequest requestWithURL:url];
    req.timeoutInterval = connect || [path isEqual:@"me"] ? 6 : 20;
    [req setValue:@"application/json" forHTTPHeaderField:@"Accept"];
    [req setValue:@"1" forHTTPHeaderField:@"X-CloudNotes"];
    [req setValue:@"1" forHTTPHeaderField:@"X-Xuye"];
    if (account.length)
        [req setValue:account forHTTPHeaderField:@"X-Account"];
    NSString *token = connect ? @"" : [self tokenFor:origin];
    if (token.length)
        [req setValue:[@"xy_session=" stringByAppendingString:token] forHTTPHeaderField:@"Cookie"];
    if (body.length) {
        req.HTTPMethod = @"POST";
        req.HTTPBody = [body dataUsingEncoding:NSUTF8StringEncoding];
        [req setValue:@"application/json; charset=utf-8" forHTTPHeaderField:@"Content-Type"];
    }
    [[self.session
        dataTaskWithRequest:req
          completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
              NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
              if (error || ![http isKindOfClass:[NSHTTPURLResponse class]] ||
                  ![http.MIMEType isEqual:@"application/json"] ||
                  (http.statusCode >= 300 && http.statusCode < 400) || !data.length ||
                  data.length > 32 * 1024 * 1024) {
                  reply(nil, @"无法连接 CloudNotes，请检查服务地址、网络与本地网络权限");
                  return;
              }
              if (connect) {
                  id info = [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
                  if (http.statusCode != 200 || ![info isKindOfClass:[NSDictionary class]] ||
                      ![@[ @"cloudnotes", @"xuye" ] containsObject:text(info[@"app"])]) {
                      reply(nil, @"该地址未提供 CloudNotes 服务");
                      return;
                  }
                  self.origin = origin;
                  [[NSUserDefaults standardUserDefaults] setObject:origin forKey:@"service"];
                  reload();
                  success(reply);
                  return;
              }
              if (![origin isEqual:self.origin]) {
                  reply(nil, @"同步地址已更改，请重新打开");
                  return;
              }
              if (http.statusCode == 200 && [@[ @"auth", @"account", @"logout" ] containsObject:path]) {
                  NSString *cookie = [http valueForHTTPHeaderField:@"Set-Cookie"];
                  NSString *pair = [[cookie componentsSeparatedByString:@";"] firstObject];
                  BOOL valid = pair && matches(pair, @"\\Axy_session=[a-zA-Z0-9_-]{0,100}\\z");
                  if ([path isEqual:@"auth"] && (!valid || pair.length <= @"xy_session=".length)) {
                      reply(nil, @"未收到有效登录凭据");
                      return;
                  }
                  if (valid && ![self save:[pair substringFromIndex:@"xy_session=".length] origin:origin]) {
                      reply(nil, @"无法保存本机登录状态，请检查存储空间");
                      return;
                  }
              }
              NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
              if (json)
                  reply(@{@"status" : @(http.statusCode), @"json" : json}, nil);
              else
                  reply(nil, @"同步服务返回的内容无法读取");
          }] resume];
}
@end
