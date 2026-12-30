#import "Browser.h"

@interface CNAppDelegate : NSObject <NSApplicationDelegate>
@property(nonatomic, strong) NSWindow *window;
@property(nonatomic, strong) CNBrowser *browser;
@end

static NSMenu *submenu(NSMenu *bar, NSString *title) {
    NSMenuItem *item = [bar addItemWithTitle:title action:NULL keyEquivalent:@""];
    NSMenu *menu = [[NSMenu alloc] initWithTitle:title];
    item.submenu = menu;
    return menu;
}

@implementation CNAppDelegate
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    NSApplication *app = [NSApplication sharedApplication];
    NSMenu *bar = [NSMenu new];
    NSMenu *main = submenu(bar, @"CloudNotes");
    [main addItemWithTitle:@"关于 CloudNotes" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
    [main addItem:[NSMenuItem separatorItem]];
    [main addItemWithTitle:@"隐藏 CloudNotes" action:@selector(hide:) keyEquivalent:@"h"];
    [main addItemWithTitle:@"退出 CloudNotes" action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenu *edit = submenu(bar, @"编辑");
    [edit addItemWithTitle:@"撤销" action:NSSelectorFromString(@"undo:") keyEquivalent:@"z"];
    [edit addItemWithTitle:@"重做" action:NSSelectorFromString(@"redo:") keyEquivalent:@"Z"];
    [edit addItem:[NSMenuItem separatorItem]];
    [edit addItemWithTitle:@"剪切" action:NSSelectorFromString(@"cut:") keyEquivalent:@"x"];
    [edit addItemWithTitle:@"复制" action:NSSelectorFromString(@"copy:") keyEquivalent:@"c"];
    [edit addItemWithTitle:@"粘贴" action:NSSelectorFromString(@"paste:") keyEquivalent:@"v"];
    [edit addItemWithTitle:@"全选" action:NSSelectorFromString(@"selectAll:") keyEquivalent:@"a"];
    NSMenu *window = submenu(bar, @"窗口");
    [window addItemWithTitle:@"最小化" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    [window addItemWithTitle:@"缩放" action:@selector(performZoom:) keyEquivalent:@""];
    [window addItemWithTitle:@"关闭" action:@selector(performClose:) keyEquivalent:@"w"];
    app.mainMenu = bar;
    app.windowsMenu = window;

    CGRect frame = {{0, 0}, {1160, 790}};
    self.window =
        [[NSWindow alloc] initWithContentRect:frame
                                    styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable |
                                              NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable
                                      backing:NSBackingStoreBuffered
                                        defer:NO];
    self.window.releasedWhenClosed = NO;
    self.window.title = @"CloudNotes";
    self.window.minSize = (CGSize){440, 520};
    [self.window center];
    [self.window setFrameAutosaveName:@"CloudNotesMain"];
    self.browser = [CNBrowser new];
    self.window.contentView = [self.browser createView:frame];
    [self.window makeKeyAndOrderFront:nil];
    [self.window makeFirstResponder:self.browser.web];
    [app activateIgnoringOtherApps:YES];
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)sender {
    return YES;
}
@end

int main(void) {
    @autoreleasepool {
        NSApplication *app = [NSApplication sharedApplication];
        __attribute__((objc_precise_lifetime)) CNAppDelegate *delegate = [CNAppDelegate new];
        app.delegate = delegate;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        [app run];
    }
    return 0;
}
