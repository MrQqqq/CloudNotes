#import "Host.h"

#if CN_MAC
@interface CNBrowser
    : NSObject <WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply, WKURLSchemeHandler>
#else
@interface CNBrowser : UIViewController <WKUIDelegate, WKNavigationDelegate, WKScriptMessageHandlerWithReply,
                                         WKURLSchemeHandler, UIDocumentPickerDelegate>
#endif
@property(nonatomic, strong) WKWebView *web;
@property(nonatomic, strong) CNTransport *transport;
@property(nonatomic, strong) NSMutableData *exportData;
@property(nonatomic, copy) NSString *exportName;
@property(nonatomic, strong) NSURL *temporaryFolder;
- (WKWebView *)createView:(CGRect)frame;
@end
