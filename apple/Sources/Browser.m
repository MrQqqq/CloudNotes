#import "Browser.h"

static NSString *const Home = @"cloudnotes://localhost/index.html";

@implementation CNBrowser
- (void)bootstrap:(WKUserContentController *)scripts {
#if CN_MAC
    NSString *platform = @"macOS";
#else
    NSString *platform =
        [UIDevice currentDevice].userInterfaceIdiom == UIUserInterfaceIdiomPad ? @"iPadOS" : @"iOS";
#endif
    NSData *data =
        [NSJSONSerialization dataWithJSONObject:@{@"platform" : platform, @"origin" : self.transport.origin}
                                        options:0
                                          error:NULL];
    NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    NSString *source = [NSString stringWithFormat:@"window.CloudNotesApple=Object.freeze(%@);", json];
    [scripts removeAllUserScripts];
    [scripts addUserScript:[[WKUserScript alloc] initWithSource:source
                                                  injectionTime:WKUserScriptInjectionTimeAtDocumentStart
                                               forMainFrameOnly:YES]];
}

- (WKWebView *)createView:(CGRect)frame {
    self.transport = [CNTransport new];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    [config setURLSchemeHandler:self forURLScheme:@"cloudnotes"];
    [config.userContentController addScriptMessageHandlerWithReply:self
                                                      contentWorld:[WKContentWorld pageWorld]
                                                              name:@"cloudNotes"];
    [self bootstrap:config.userContentController];
    self.web = [[WKWebView alloc] initWithFrame:frame configuration:config];
    self.web.navigationDelegate = self;
    self.web.UIDelegate = self;
    [self.web loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:Home]]];
    return self.web;
}

#if !CN_MAC
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor systemBackgroundColor];
    WKWebView *web = [self createView:self.view.bounds];
    web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    [self.view addSubview:web];
}
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    self.web.frame = self.view.safeAreaLayoutGuide.layoutFrame;
}
#endif

// Only the installed Web directory can supply resources. No filesystem or network proxy.
- (void)webView:(WKWebView *)view startURLSchemeTask:(id<WKURLSchemeTask>)task {
    NSURL *url = task.request.URL;
    NSString *path = url.path ?: @"";
    NSDictionary *types = @{
        @"html" : @"text/html; charset=utf-8",
        @"js" : @"text/javascript; charset=utf-8",
        @"css" : @"text/css; charset=utf-8",
        @"svg" : @"image/svg+xml",
        @"png" : @"image/png",
        @"woff2" : @"font/woff2"
    };
    NSData *data = nil;
    if ([url.host isEqual:@"localhost"] &&
        matches(path,
                @"\\A/(?:index\\.html|[A-Za-z0-9_-]+\\.(?:png|svg)|assets/[A-Za-z0-9_-]+\\.(?:js|css)|fonts/[A-Za-z0-9._-]+\\.woff2)\\z")) {
        NSURL *root = [[[NSBundle mainBundle] resourceURL] URLByAppendingPathComponent:@"Web" isDirectory:YES];
        data = [NSData dataWithContentsOfURL:[root URLByAppendingPathComponent:[path substringFromIndex:1]]];
    }
    NSDictionary *headers = @{
        @"Content-Type" : types[path.pathExtension] ?: @"text/plain",
        @"Access-Control-Allow-Origin" : @"*",
        @"Cache-Control" : @"no-store",
        @"Content-Security-Policy" :
            @"default-src 'none'; script-src cloudnotes:; style-src cloudnotes: 'unsafe-inline'; img-src cloudnotes: data: blob:; font-src cloudnotes: data:; base-uri 'none'; form-action 'none'"
    };
    [task didReceiveResponse:[[NSHTTPURLResponse alloc] initWithURL:url
                                                         statusCode:data ? 200 : 404
                                                        HTTPVersion:@"HTTP/1.1"
                                                       headerFields:headers]];
    if (data)
        [task didReceiveData:data];
    [task didFinish];
}

- (void)webView:(WKWebView *)view stopURLSchemeTask:(id<WKURLSchemeTask>)task {
    // Reads complete synchronously; there is no outstanding task to cancel.
}

- (void)webView:(WKWebView *)view
    decidePolicyForNavigationAction:(WKNavigationAction *)action
                    decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSURL *url = action.request.URL;
    if (action.targetFrame.isMainFrame && [Home isEqual:url.absoluteString]) {
        decide(WKNavigationActionPolicyAllow);
        return;
    }
    decide(WKNavigationActionPolicyCancel);
    if (action.navigationType == WKNavigationTypeLinkActivated &&
        [@[ @"https", @"http" ] containsObject:url.scheme.lowercaseString]) {
#if CN_MAC
        [[NSWorkspace sharedWorkspace] openURL:url];
#else
        [[UIApplication sharedApplication] openURL:url options:[NSDictionary new] completionHandler:nil];
#endif
    }
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
    self.exportData = nil;
    [view loadRequest:[NSURLRequest requestWithURL:[NSURL URLWithString:Home]]];
}

- (void)userContentController:(WKUserContentController *)controller
      didReceiveScriptMessage:(WKScriptMessage *)message
                 replyHandler:(Reply)reply {
    if (!message.frameInfo.isMainFrame || ![Home isEqual:message.frameInfo.request.URL.absoluteString] ||
        ![message.body isKindOfClass:[NSDictionary class]]) {
        reply(nil, @"无法识别的页面");
        return;
    }
    NSDictionary *body = message.body;
    NSString *action = text(body[@"action"]);
    if ([action isEqual:@"connect"] || [action isEqual:@"request"]) {
        [self.transport handle:body
                        reload:^{
                            [self bootstrap:controller];
                        }
                         reply:reply];
        return;
    }
    if ([action isEqual:@"begin"]) {
        if (self.exportData || self.temporaryFolder) {
            reply(nil, @"请先完成上一次导出");
            return;
        }
        NSString *name = text(body[@"name"]);
        NSDictionary *types =
            @{
                @"md" : @"text/markdown",
                @"zip" : @"application/zip",
                @"json" : @"application/json",
                @"docx" : @"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                @"pdf" : @"application/pdf",
                @"epub" : @"application/epub+zip",
                @"html" : @"text/html",
                @"txt" : @"text/plain",
                @"xlsx" : @"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            };
        if (name.length > 160 || !matches(name, @"\\A[^/\\\\:\\p{Cc}]+\\z") ||
            ![types[name.pathExtension] isEqual:body[@"mime"]]) {
            reply(nil, @"文件名或格式无效");
            return;
        }
        self.exportName = [name hasPrefix:@"."] ? [@"CloudNotes-" stringByAppendingString:name] : name;
        self.exportData = [NSMutableData new];
    } else if ([action isEqual:@"abort"]) {
        self.exportData = nil;
    } else if ([action isEqual:@"append"] && self.exportData) {
        NSString *chunk = text(body[@"chunk"]);
        NSData *bytes =
            chunk.length <= 65536 ? [[NSData alloc] initWithBase64EncodedString:chunk options:0] : nil;
        if (!bytes.length || bytes.length + self.exportData.length > 256 * 1024 * 1024) {
            self.exportData = nil;
            reply(nil, @"导出数据无效或超过 256 MB");
            return;
        }
        [self.exportData appendData:bytes];
    } else if ([action isEqual:@"finish"] && self.exportData) {
        [self exportFile:reply];
        return;
    } else {
        reply(nil, @"操作无效");
        return;
    }
    success(reply);
}

#if CN_MAC
- (void)exportFile:(Reply)reply {
    NSSavePanel *panel = [NSSavePanel savePanel];
    panel.nameFieldStringValue = self.exportName;
    [panel beginSheetModalForWindow:self.web.window
                  completionHandler:^(NSModalResponse choice) {
                      BOOL ok = choice != NSModalResponseOK || [self.exportData writeToURL:panel.URL
                                                                                   options:NSDataWritingAtomic
                                                                                     error:NULL];
                      self.exportData = nil;
                      if (ok)
                          success(reply);
                      else
                          reply(nil, @"文件保存失败，请检查目标位置");
                  }];
}
- (void)webView:(WKWebView *)view
    runOpenPanelWithParameters:(WKOpenPanelParameters *)parameters
              initiatedByFrame:(WKFrameInfo *)frame
             completionHandler:(void (^)(NSArray *))done {
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection;
    panel.canChooseDirectories = NO;
    [panel beginSheetModalForWindow:view.window
                  completionHandler:^(NSModalResponse choice) {
                      done(choice == NSModalResponseOK ? panel.URLs : nil);
                  }];
}
#else
- (void)clearExport {
    if (self.temporaryFolder)
        [[NSFileManager defaultManager] removeItemAtURL:self.temporaryFolder error:NULL];
    self.temporaryFolder = nil;
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)picker {
    [self clearExport];
}
- (void)documentPicker:(UIDocumentPickerViewController *)picker didPickDocumentsAtURLs:(NSArray *)urls {
    [self clearExport];
}
- (void)exportFile:(Reply)reply {
    NSFileManager *fm = [NSFileManager defaultManager];
    NSURL *dir = [fm.temporaryDirectory URLByAppendingPathComponent:[NSUUID UUID].UUIDString isDirectory:YES];
    NSURL *out = [dir URLByAppendingPathComponent:self.exportName];
    self.temporaryFolder = dir;
    BOOL ok = !self.presentedViewController &&
              [fm createDirectoryAtURL:dir withIntermediateDirectories:NO attributes:nil error:NULL] &&
              [self.exportData writeToURL:out options:NSDataWritingAtomic error:NULL];
    self.exportData = nil;
    if (!ok) {
        [self clearExport];
        reply(nil, @"暂时无法导出，请稍后重试");
        return;
    }
    UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc] initForExportingURLs:@[ out ]
                                                                                                   asCopy:YES];
    picker.delegate = self;
    [self presentViewController:picker animated:YES completion:nil];
    success(reply);
}
#endif

- (void)showMessage:(NSString *)message confirm:(BOOL)confirm done:(void (^)(BOOL))done {
#if CN_MAC
    NSAlert *alert = [NSAlert new];
    alert.messageText = @"CloudNotes";
    alert.informativeText = message;
    [alert addButtonWithTitle:@"确定"];
    if (confirm)
        [alert addButtonWithTitle:@"取消"];
    [alert beginSheetModalForWindow:self.web.window
                  completionHandler:^(NSModalResponse choice) {
                      done(choice == NSAlertFirstButtonReturn);
                  }];
#else
    if (self.presentedViewController) {
        done(NO);
        return;
    }
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"CloudNotes"
                                                                   message:message
                                                            preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"确定"
                                              style:UIAlertActionStyleDefault
                                            handler:^(UIAlertAction *a) {
                                                done(YES);
                                            }]];
    if (confirm)
        [alert addAction:[UIAlertAction actionWithTitle:@"取消"
                                                  style:UIAlertActionStyleCancel
                                                handler:^(UIAlertAction *a) {
                                                    done(NO);
                                                }]];
    [self presentViewController:alert animated:YES completion:nil];
#endif
}
- (void)webView:(WKWebView *)view
    runJavaScriptConfirmPanelWithMessage:(NSString *)message
                        initiatedByFrame:(WKFrameInfo *)frame
                       completionHandler:(void (^)(BOOL))done {
    [self showMessage:message confirm:YES done:done];
}
- (void)webView:(WKWebView *)view
    runJavaScriptAlertPanelWithMessage:(NSString *)message
                      initiatedByFrame:(WKFrameInfo *)frame
                     completionHandler:(void (^)(void))done {
    [self showMessage:message
              confirm:NO
                 done:^(BOOL ignored) {
                     done();
                 }];
}
@end
