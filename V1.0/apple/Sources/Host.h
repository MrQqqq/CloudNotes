#pragma once
#ifdef CN_CROSS
#include "../Cross/Apple64.h"
#else
#import <Foundation/Foundation.h>
#if CN_MAC
#import <AppKit/AppKit.h>
#else
#import <UIKit/UIKit.h>
#endif
#import <WebKit/WebKit.h>
#endif

typedef void (^Reply)(id, NSString *);
static inline void success(Reply reply) {
    reply(@{@"status" : @200, @"json" : @"{}"}, nil);
}
static inline NSString *text(id value) { return [value isKindOfClass:[NSString class]] ? value : @""; }
static inline BOOL matches(NSString *value, NSString *pattern) {
    return [value rangeOfString:pattern options:NSRegularExpressionSearch].location != NSNotFound;
}

@interface CNTransport : NSObject <NSURLSessionTaskDelegate>
@property(nonatomic, copy) NSString *origin;
@property(nonatomic, strong) NSURLSession *session;
@property(nonatomic, strong) NSURL *credentials;
- (void)handle:(NSDictionary *)message reload:(void (^)(void))reload reply:(Reply)reply;
@end
