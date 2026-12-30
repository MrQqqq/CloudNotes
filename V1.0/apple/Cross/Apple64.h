// Declarations for the 64-bit ABI used by this client on a non-Apple build host.
// The native Xcode build always compiles against the selected SDK instead.
#pragma once
#define nil ((id)0)
#define NULL ((void *)0)
#define YES __objc_yes
#define NO __objc_no
#if __OBJC_BOOL_IS_BOOL
typedef _Bool BOOL;
#else
typedef signed char BOOL;
#endif
typedef long NSInteger;
typedef unsigned long NSUInteger;
typedef struct {NSUInteger location,length;} NSRange;
typedef struct CGPoint {double x,y;} CGPoint;
typedef struct CGSize {double width,height;} CGSize;
typedef struct CGRect {CGPoint origin; CGSize size;} CGRect;
#define NSNotFound __LONG_MAX__
enum { NSRegularExpressionSearch=1024, NSUTF8StringEncoding=4, NSDataWritingAtomic=1,
    NSDataWritingFileProtectionCompleteUntilFirstUserAuthentication=0x30000000,
    NSApplicationSupportDirectory=14, NSUserDomainMask=1 };
@class NSString, NSData, NSArray, NSDictionary, NSURL, NSError, NSNotification;
extern NSString *const NSFilePosixPermissions;
extern SEL NSSelectorFromString(NSString *);
extern NSString *NSStringFromClass(Class);
// Clang folds ivar offsets for direct NSObject subclasses into their accessors.
// Reserve the runtime's first word so ARC never treats isa as a strong property.
__attribute__((objc_root_class))
@interface NSObject {
    Class isa;
}
+(instancetype)alloc;
+(instancetype)new;
+(Class)class;
-(instancetype)init;
-(BOOL)isKindOfClass:(Class)c;
-(BOOL)isEqual:(id)other;
@end
@interface NSString : NSObject
@property(readonly) NSUInteger length;
@property(readonly) NSString *lowercaseString,*pathExtension;
@property(readonly) NSInteger integerValue;
+(instancetype)stringWithFormat:(NSString *)format,...;
-(instancetype)initWithData:(NSData *)d encoding:(NSUInteger)e;
-(NSData *)dataUsingEncoding:(NSUInteger)e;
-(NSRange)rangeOfString:(NSString *)s options:(NSUInteger)o;
-(NSString *)stringByAppendingString:(NSString *)s;
-(NSArray *)componentsSeparatedByString:(NSString *)s;
-(NSString *)substringFromIndex:(NSUInteger)i;
-(BOOL)hasPrefix:(NSString *)s;
-(BOOL)isEqualToString:(NSString *)other;
@end
@interface NSNumber : NSObject
@property(readonly) NSInteger integerValue;
+(instancetype)numberWithInt:(int)i;
+(instancetype)numberWithLong:(long)i;
+(instancetype)numberWithInteger:(NSInteger)i;
@end
@interface NSArray : NSObject
+(instancetype)arrayWithObjects:(const id [])p count:(NSUInteger)n;
-(id)objectAtIndexedSubscript:(NSUInteger)i;
-(id)firstObject;
-(BOOL)containsObject:(id)o;
@end
@interface NSDictionary : NSObject
+(instancetype)dictionaryWithObjects:(const id [])p forKeys:(const id [])q count:(NSUInteger)n;
-(id)objectForKeyedSubscript:(id)key;
@end
@interface NSData : NSObject
@property(readonly) NSUInteger length;
+(instancetype)dataWithContentsOfURL:(NSURL *)url;
-(instancetype)initWithBase64EncodedString:(NSString *)s options:(NSUInteger)o;
-(BOOL)writeToURL:(NSURL *)u options:(NSUInteger)o error:(NSError **)err;
@end
@interface NSMutableData : NSData
-(void)appendData:(NSData *)d;
@end
@interface NSJSONSerialization : NSObject
+(NSData *)dataWithJSONObject:(id)obj options:(NSUInteger)o error:(NSError **)err;
+(id)JSONObjectWithData:(NSData *)d options:(NSUInteger)o error:(NSError **)err;
@end
@interface NSUUID : NSObject
+(NSUUID *)UUID;
@property(readonly) NSString *UUIDString;
@end
@interface NSUserDefaults : NSObject
+(NSUserDefaults *)standardUserDefaults;
-(NSString *)stringForKey:(NSString *)k;
-(void)setObject:(id)v forKey:(NSString *)k;
@end
@interface NSURL : NSObject
@property(readonly) NSString *path,*absoluteString,*scheme,*host;
+(instancetype)URLWithString:(NSString *)s;
-(NSURL *)URLByAppendingPathComponent:(NSString *)s;
-(NSURL *)URLByAppendingPathComponent:(NSString *)s isDirectory:(BOOL)d;
@end
@interface NSURLComponents : NSObject
@property(readonly) NSString *host,*scheme,*user,*password,*fragment,*query,*string;
@property(readonly) NSNumber *port;
@property(copy) NSString *path;
+(instancetype)componentsWithString:(NSString *)s;
@end
@interface NSFileManager : NSObject
+(NSFileManager *)defaultManager;
@property(readonly) NSURL *temporaryDirectory;
-(NSArray *)URLsForDirectory:(NSUInteger)dir inDomains:(NSUInteger)m;
-(BOOL)createDirectoryAtURL:(NSURL *)u withIntermediateDirectories:(BOOL)b attributes:(NSDictionary *)attr error:(NSError **)err;
-(BOOL)setAttributes:(NSDictionary *)a ofItemAtPath:(NSString *)p error:(NSError **)err;
-(BOOL)fileExistsAtPath:(NSString *)p;
-(BOOL)removeItemAtURL:(NSURL *)u error:(NSError **)err;
@end
@interface NSBundle : NSObject
+(NSBundle *)mainBundle;
@property(readonly) NSURL *resourceURL;
@end
@interface NSURLRequest : NSObject
+(instancetype)requestWithURL:(NSURL *)url;
@property(readonly) NSURL *URL;
@end
@interface NSMutableURLRequest : NSURLRequest
@property double timeoutInterval;
@property(copy) NSString *HTTPMethod;
@property(copy) NSData *HTTPBody;
-(void)setValue:(NSString *)v forHTTPHeaderField:(NSString *)k;
@end
@interface NSURLResponse : NSObject
@property(readonly) NSString *MIMEType;
@end
@interface NSHTTPURLResponse : NSURLResponse
@property(readonly) NSInteger statusCode;
-(instancetype)initWithURL:(NSURL *)url statusCode:(NSInteger)code HTTPVersion:(NSString *)v headerFields:(NSDictionary *)h;
-(NSString *)valueForHTTPHeaderField:(NSString *)k;
@end
@interface NSOperationQueue : NSObject
+(NSOperationQueue *)mainQueue;
@end
@protocol NSURLSessionTaskDelegate @end
@interface NSURLSessionConfiguration : NSObject
+(instancetype)ephemeralSessionConfiguration;
@property BOOL HTTPShouldSetCookies;
@property(strong) id HTTPCookieStorage,URLCredentialStorage,URLCache;
@property double timeoutIntervalForResource;
@end
@interface NSURLSessionTask : NSObject
-(void)resume;
@end
@interface NSURLSession : NSObject
+(instancetype)sessionWithConfiguration:(NSURLSessionConfiguration *)c delegate:(id)d delegateQueue:(NSOperationQueue *)q;
-(NSURLSessionTask *)dataTaskWithRequest:(NSURLRequest *)req completionHandler:(void (^)(NSData *,NSURLResponse *,NSError *))block;
@end
#if CN_MAC
typedef NSInteger NSModalResponse;
enum { NSWindowStyleMaskTitled=1, NSWindowStyleMaskClosable=2, NSWindowStyleMaskMiniaturizable=4,
    NSWindowStyleMaskResizable=8, NSBackingStoreBuffered=2, NSModalResponseOK=1, NSAlertFirstButtonReturn=1000,
    NSApplicationActivationPolicyRegular=0 };
@protocol NSApplicationDelegate @end
@class NSMenu, NSWindow;
@interface NSMenuItem : NSObject
@property(strong) NSMenu *submenu;
+(NSMenuItem *)separatorItem;
@end
@interface NSMenu : NSObject
-(instancetype)initWithTitle:(NSString *)t;
-(NSMenuItem *)addItemWithTitle:(NSString *)t action:(SEL)a keyEquivalent:(NSString *)key;
-(void)addItem:(NSMenuItem *)v;
@end
@interface NSApplication : NSObject
+(NSApplication *)sharedApplication;
@property(weak) id delegate;
@property(strong) NSMenu *mainMenu,*windowsMenu;
-(BOOL)setActivationPolicy:(NSInteger)p;
-(void)activateIgnoringOtherApps:(BOOL)b;
-(void)run;
-(void)hide:(id)s;
-(void)terminate:(id)s;
-(void)orderFrontStandardAboutPanel:(id)s;
@end
@interface NSView : NSObject
@property(readonly) NSWindow *window;
@end
@interface NSWindow : NSObject
-(instancetype)initWithContentRect:(CGRect)r styleMask:(NSUInteger)m backing:(NSUInteger)b defer:(BOOL)d;
@property BOOL releasedWhenClosed;
@property(copy) NSString *title;
@property CGSize minSize;
@property(strong) NSView *contentView;
-(void)center;
-(BOOL)setFrameAutosaveName:(NSString *)s;
-(void)makeKeyAndOrderFront:(id)s;
-(BOOL)makeFirstResponder:(id)r;
-(void)performClose:(id)s;
-(void)performZoom:(id)s;
-(void)performMiniaturize:(id)s;
@end
@interface NSWorkspace : NSObject
+(NSWorkspace *)sharedWorkspace;
-(BOOL)openURL:(NSURL *)u;
@end
@interface NSAlert : NSObject
@property(copy) NSString *messageText,*informativeText;
-(id)addButtonWithTitle:(NSString *)s;
-(void)beginSheetModalForWindow:(NSWindow *)w completionHandler:(void (^)(NSModalResponse))block;
@end
@interface NSSavePanel : NSObject
+(NSSavePanel *)savePanel;
@property(copy) NSString *nameFieldStringValue;
@property(readonly) NSURL *URL;
-(void)beginSheetModalForWindow:(NSWindow *)w completionHandler:(void (^)(NSModalResponse))block;
@end
@interface NSOpenPanel : NSSavePanel
+(NSOpenPanel *)openPanel;
@property BOOL allowsMultipleSelection,canChooseDirectories;
@property(readonly) NSArray *URLs;
@end
@interface WKOpenPanelParameters : NSObject
@property(readonly) BOOL allowsMultipleSelection;
@end
#define CNView NSView
#else
extern int UIApplicationMain(int,char **,NSString *,NSString *);
enum { UIUserInterfaceIdiomPad=1, UIScrollViewContentInsetAdjustmentNever=2,
    UIAlertControllerStyleAlert=1, UIAlertActionStyleDefault=0, UIAlertActionStyleCancel=1 };
@protocol UIApplicationDelegate @end
@protocol UIWindowSceneDelegate @end
@protocol UIDocumentPickerDelegate @end
@class UISceneSession, UISceneConnectionOptions;
@interface UIScene : NSObject @end
@interface UIWindowScene : UIScene @end
@interface UIApplication : NSObject
+(UIApplication *)sharedApplication;
-(void)openURL:(NSURL *)u options:(NSDictionary *)options completionHandler:(void (^)(BOOL))done;
@end
@interface UIDevice : NSObject
+(UIDevice *)currentDevice;
@property(readonly) NSInteger userInterfaceIdiom;
@end
@interface UIColor : NSObject
+(UIColor *)systemBackgroundColor;
@end
@interface UIResponder : NSObject @end
@interface UILayoutGuide : NSObject
@property(readonly) CGRect layoutFrame;
@end
@interface UIView : UIResponder
@property CGRect frame,bounds;
@property(strong) UIColor *backgroundColor;
@property(readonly) UILayoutGuide *safeAreaLayoutGuide;
-(void)addSubview:(UIView *)v;
@end
@interface UIScrollView : UIView
@property NSInteger contentInsetAdjustmentBehavior;
@end
@interface UIViewController : UIResponder
@property(readonly) UIView *view;
@property(readonly) UIViewController *presentedViewController;
-(void)viewDidLoad;
-(void)viewDidLayoutSubviews;
-(void)presentViewController:(UIViewController *)v animated:(BOOL)b completion:(void (^)(void))block;
@end
@interface UIWindow : UIView
-(instancetype)initWithWindowScene:(UIWindowScene *)scene;
@property(strong) UIViewController *rootViewController;
-(void)makeKeyAndVisible;
@end
@interface UIDocumentPickerViewController : UIViewController
-(instancetype)initForExportingURLs:(NSArray *)urls asCopy:(BOOL)b;
@property(weak) id delegate;
@end
@interface UIAlertAction : NSObject
+(instancetype)actionWithTitle:(NSString *)title style:(NSInteger)s handler:(void (^)(UIAlertAction *))block;
@end
@interface UIAlertController : UIViewController
+(instancetype)alertControllerWithTitle:(NSString *)title message:(NSString *)msg preferredStyle:(NSInteger)s;
-(void)addAction:(UIAlertAction *)a;
@end
#define CNView UIView
#endif
@protocol WKUIDelegate @end
@protocol WKNavigationDelegate @end
@protocol WKScriptMessageHandlerWithReply @end
@protocol WKURLSchemeHandler @end
@protocol WKURLSchemeTask
@property(readonly) NSURLRequest *request;
-(void)didReceiveResponse:(NSURLResponse *)response;
-(void)didReceiveData:(NSData *)data;
-(void)didFinish;
@end
typedef NSInteger WKNavigationActionPolicy;
enum { WKNavigationActionPolicyAllow=1, WKNavigationActionPolicyCancel=0, WKNavigationTypeLinkActivated=0,
    WKUserScriptInjectionTimeAtDocumentStart=0 };
@interface WKFrameInfo : NSObject
@property(readonly,getter=isMainFrame) BOOL mainFrame;
@property(readonly) NSURLRequest *request;
@end
@interface WKScriptMessage : NSObject
@property(readonly) WKFrameInfo *frameInfo;
@property(readonly) id body;
@end
@interface WKNavigationAction : NSObject
@property(readonly) WKFrameInfo *targetFrame;
@property(readonly) NSURLRequest *request;
@property(readonly) NSInteger navigationType;
@end
@interface WKContentWorld : NSObject
+(WKContentWorld *)pageWorld;
@end
@interface WKUserScript : NSObject
-(instancetype)initWithSource:(NSString *)s injectionTime:(NSInteger)t forMainFrameOnly:(BOOL)b;
@end
@interface WKUserContentController : NSObject
-(void)removeAllUserScripts;
-(void)addUserScript:(WKUserScript *)script;
-(void)addScriptMessageHandlerWithReply:(id)handler contentWorld:(WKContentWorld *)w name:(NSString *)n;
@end
@interface WKWebViewConfiguration : NSObject
-(void)setURLSchemeHandler:(id)h forURLScheme:(NSString *)s;
@property(readonly) WKUserContentController *userContentController;
@end
@interface WKWebView : CNView
-(instancetype)initWithFrame:(CGRect)frame configuration:(WKWebViewConfiguration *)config;
@property(weak) id UIDelegate,navigationDelegate;
-(id)loadRequest:(NSURLRequest *)r;
#if !CN_MAC
@property(readonly) UIScrollView *scrollView;
#endif
@end
