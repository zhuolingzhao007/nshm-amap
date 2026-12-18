#import "NshmAmap.h"
#import <AMapFoundationKit/AMapFoundationKit.h>
#import <MAMapKit/MAMapKit.h>
#import <math.h>
#import <objc/runtime.h>

static const void *NshmMarkerIdKey = &NshmMarkerIdKey;

static UIImage *NshmImageFromDataURI(NSString *uri) {
  if (![uri isKindOfClass:[NSString class]]) return nil;
  NSRange comma = [uri rangeOfString:@","];
  if (comma.location == NSNotFound) return nil;
  NSString *metadata = [uri substringToIndex:comma.location];
  if (![metadata containsString:@"base64"]) return nil;
  NSString *encoded = [uri substringFromIndex:comma.location + 1];
  NSData *data = [[NSData alloc] initWithBase64EncodedString:encoded options:NSDataBase64DecodingIgnoreUnknownCharacters];
  return data.length > 0 ? [UIImage imageWithData:data] : nil;
}

static CGPoint NshmAnchorOffset(NSString *anchor, CGSize size) {
  CGFloat x = 0.5;
  CGFloat y = 1.0;
  if ([anchor isEqualToString:@"center"]) {
    y = 0.5;
  } else if ([anchor hasPrefix:@"top"]) {
    y = 0.0;
  } else if ([anchor hasPrefix:@"middle"]) {
    y = 0.5;
  }
  if ([anchor hasSuffix:@"left"]) x = 0.0;
  else if ([anchor hasSuffix:@"right"]) x = 1.0;
  return CGPointMake((0.5 - x) * size.width, (0.5 - y) * size.height);
}

@interface NshmAmapMapView : NSObject <MAMapViewDelegate>
@property (nonatomic, strong) UIView *container;
@property (nonatomic, strong) MAMapView *mapView;
@property (nonatomic, copy) NSString *apiKey;
@property (nonatomic, assign) void *callbackContext;
@property (nonatomic, assign) NshmAmapEventCallback callback;
@property (nonatomic, assign) BOOL hasCamera;
@property (nonatomic, assign) BOOL hasPrivacy;
@property (nonatomic, assign) BOOL hasApiKey;
@property (nonatomic, assign) BOOL privacyAccepted;
@property (nonatomic, assign) BOOL privacyErrorSent;
@property (nonatomic, assign) BOOL keyErrorSent;
@property (nonatomic, assign) BOOL invalidated;
@property (nonatomic, assign) CLLocationCoordinate2D cameraCenter;
@property (nonatomic, assign) CGFloat cameraZoom;
@property (nonatomic, copy) NSString *optionsJSON;
@property (nonatomic, copy) NSString *markersJSON;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSNumber *> *markerDraggable;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSString *> *markerIcons;
@property (nonatomic, strong) NSMutableDictionary<NSString *, NSString *> *markerAnchors;
- (instancetype)initWithContext:(void *)context callback:(NshmAmapEventCallback)callback;
- (void)ensureMap;
- (void)applyCamera;
- (void)applyCameraAnimated:(BOOL)animated;
- (void)applyOptions;
- (void)applyMarkers;
- (void)invalidate;
@end

@implementation NshmAmapMapView

- (instancetype)initWithContext:(void *)context callback:(NshmAmapEventCallback)callback {
  self = [super init];
  if (self) {
    _container = [[UIView alloc] initWithFrame:CGRectZero];
    _callbackContext = context;
    _callback = callback;
    _markerDraggable = [NSMutableDictionary dictionary];
    _markerIcons = [NSMutableDictionary dictionary];
    _markerAnchors = [NSMutableDictionary dictionary];
  }
  return self;
}

- (void)emit:(NSString *)name payload:(NSDictionary *)payload {
  if (self.callback == NULL) return;
  NSData *data = [NSJSONSerialization dataWithJSONObject:payload options:0 error:nil];
  NSString *json = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
  self.callback(self.callbackContext, name.UTF8String, json.UTF8String);
}

- (void)emitError:(NSString *)code message:(NSString *)message {
  [self emit:@"error" payload:@{@"code": code, @"message": message}];
}

- (NSDictionary *)cameraPayload {
  CLLocationCoordinate2D center = self.mapView ? self.mapView.centerCoordinate : self.cameraCenter;
  CGFloat zoom = self.mapView ? self.mapView.zoomLevel : self.cameraZoom;
  return @{@"camera": @{@"latitude": @(center.latitude), @"longitude": @(center.longitude), @"zoom": @(zoom)}};
}

- (void)ensureMap {
  if (self.invalidated || self.mapView || !self.hasCamera || !self.hasPrivacy || !self.hasApiKey) return;
  if (!self.privacyAccepted) {
    if (!self.privacyErrorSent) {
      self.privacyErrorSent = YES;
      [self emitError:@"ERR_PRIVACY_REQUIRED" message:@"Privacy consent is required before creating the AMap map."];
    }
    return;
  }
  if (self.apiKey.length == 0) {
    if (!self.keyErrorSent) {
      self.keyErrorSent = YES;
      [self emitError:@"ERR_AMAP_KEY" message:@"An iOS AMap API key is required before creating the map."];
    }
    return;
  }

  self.privacyErrorSent = NO;
  self.keyErrorSent = NO;
  [MAMapView updatePrivacyShow:AMapPrivacyShowStatusDidShow privacyInfo:AMapPrivacyInfoStatusDidContain];
  [MAMapView updatePrivacyAgree:AMapPrivacyAgreeStatusDidAgree];
  AMapServices *services = [AMapServices sharedServices];
  services.apiKey = self.apiKey;
  services.enableHTTPS = YES;
  services.securityAgree = YES;
  services.analysisAgree = NO;

  self.mapView = [[MAMapView alloc] initWithFrame:self.container.bounds];
  self.mapView.delegate = self;
  self.mapView.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
  [self.container addSubview:self.mapView];
  [self applyOptions];
  [self applyMarkers];
  [self applyCamera];
}

- (void)applyOptions {
  if (!self.mapView || self.optionsJSON.length == 0) return;
  NSData *data = [self.optionsJSON dataUsingEncoding:NSUTF8StringEncoding];
  NSDictionary *options = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  if (![options isKindOfClass:[NSDictionary class]]) return;
  NSString *styleId = options[@"styleId"];
  if ([styleId isKindOfClass:[NSString class]] && styleId.length > 0) {
    MAMapCustomStyleOptions *style = [[MAMapCustomStyleOptions alloc] init];
    style.styleId = styleId;
    self.mapView.customMapStyleEnabled = YES;
    [self.mapView setCustomMapStyleOptions:style];
  } else {
    self.mapView.customMapStyleEnabled = NO;
  }
  NSString *mapType = options[@"mapType"];
  if ([mapType isEqualToString:@"satellite"]) self.mapView.mapType = MAMapTypeSatellite;
  else if ([mapType isEqualToString:@"night"]) self.mapView.mapType = MAMapTypeStandardNight;
  else if ([mapType isEqualToString:@"standard"]) self.mapView.mapType = MAMapTypeStandard;
  if ([options[@"traffic"] isKindOfClass:[NSNumber class]]) self.mapView.showTraffic = [options[@"traffic"] boolValue];
  if ([options[@"buildings"] isKindOfClass:[NSNumber class]]) self.mapView.showsBuildings = [options[@"buildings"] boolValue];
  if ([options[@"labels"] isKindOfClass:[NSNumber class]]) self.mapView.showsLabels = [options[@"labels"] boolValue];
  if ([options[@"compass"] isKindOfClass:[NSNumber class]]) self.mapView.showsCompass = [options[@"compass"] boolValue];
  if ([options[@"scale"] isKindOfClass:[NSNumber class]]) self.mapView.showsScale = [options[@"scale"] boolValue];
  NSDictionary *gestures = options[@"gestures"];
  if ([gestures isKindOfClass:[NSDictionary class]]) {
    if ([gestures[@"pan"] isKindOfClass:[NSNumber class]]) self.mapView.scrollEnabled = [gestures[@"pan"] boolValue];
    if ([gestures[@"zoom"] isKindOfClass:[NSNumber class]]) self.mapView.zoomEnabled = [gestures[@"zoom"] boolValue];
    if ([gestures[@"rotate"] isKindOfClass:[NSNumber class]]) {
      self.mapView.rotateEnabled = [gestures[@"rotate"] boolValue];
      self.mapView.rotateCameraEnabled = [gestures[@"rotate"] boolValue];
    }
  }
  NSString *language = options[@"language"];
  if ([language isEqualToString:@"en"]) self.mapView.mapLanguage = @1;
  else if ([language isEqualToString:@"zh-CN"]) self.mapView.mapLanguage = @0;
}

- (void)applyMarkers {
  if (!self.mapView || self.markersJSON.length == 0) return;
  NSData *data = [self.markersJSON dataUsingEncoding:NSUTF8StringEncoding];
  NSArray *markers = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
  if (![markers isKindOfClass:[NSArray class]]) return;
  [self.mapView removeAnnotations:self.mapView.annotations];
  [self.markerDraggable removeAllObjects];
  [self.markerIcons removeAllObjects];
  [self.markerAnchors removeAllObjects];
  NSMutableArray *annotations = [NSMutableArray array];
  for (NSDictionary *marker in markers) {
    if (![marker isKindOfClass:[NSDictionary class]]) continue;
    NSString *markerId = marker[@"id"];
    NSDictionary *position = marker[@"position"];
    if (![markerId isKindOfClass:[NSString class]] || ![position isKindOfClass:[NSDictionary class]]) continue;
    CLLocationCoordinate2D coordinate = CLLocationCoordinate2DMake([position[@"latitude"] doubleValue], [position[@"longitude"] doubleValue]);
    MAPointAnnotation *annotation = [[MAPointAnnotation alloc] init];
    annotation.coordinate = coordinate;
    annotation.title = [marker[@"title"] isKindOfClass:[NSString class]] ? marker[@"title"] : nil;
    annotation.subtitle = [marker[@"snippet"] isKindOfClass:[NSString class]] ? marker[@"snippet"] : nil;
    objc_setAssociatedObject(annotation, NshmMarkerIdKey, markerId, OBJC_ASSOCIATION_COPY_NONATOMIC);
    self.markerDraggable[markerId] = @([marker[@"draggable"] boolValue]);
    if ([marker[@"icon"] isKindOfClass:[NSString class]]) self.markerIcons[markerId] = marker[@"icon"];
    if ([marker[@"anchor"] isKindOfClass:[NSString class]]) self.markerAnchors[markerId] = marker[@"anchor"];
    [annotations addObject:annotation];
  }
  [self.mapView addAnnotations:annotations];
}

- (void)applyCamera {
  [self applyCameraAnimated:NO];
}

- (void)applyCameraAnimated:(BOOL)animated {
  if (!self.mapView) return;
  CLLocationCoordinate2D current = self.mapView.centerCoordinate;
  if (fabs(current.latitude - self.cameraCenter.latitude) < 1e-7 &&
      fabs(current.longitude - self.cameraCenter.longitude) < 1e-7 &&
      fabs(self.mapView.zoomLevel - self.cameraZoom) < 1e-3) {
    return;
  }
  [self.mapView setCenterCoordinate:self.cameraCenter animated:animated];
  [self.mapView setZoomLevel:self.cameraZoom animated:animated];
}

- (void)mapViewDidFinishLoadingMap:(MAMapView *)mapView {
  [self applyMarkers];
  [self emit:@"load" payload:[self cameraPayload]];
}

- (void)mapViewDidFailLoadingMap:(MAMapView *)mapView withError:(NSError *)error {
  [self emitError:@"ERR_AMAP_LOAD" message:error.localizedDescription];
}

- (void)mapView:(MAMapView *)mapView regionDidChangeAnimated:(BOOL)animated {
  [self emit:@"cameraChange" payload:[self cameraPayload]];
}

- (void)mapView:(MAMapView *)mapView didSingleTappedAtCoordinate:(CLLocationCoordinate2D)coordinate {
  [self emit:@"mapPress" payload:@{@"coordinate": @{@"latitude": @(coordinate.latitude), @"longitude": @(coordinate.longitude)}}];
}

- (void)mapView:(MAMapView *)mapView didTouchPois:(NSArray *)pois {
  for (MATouchPoi *poi in pois) {
    CLLocationCoordinate2D coordinate = poi.coordinate;
    [self emit:@"poiPress" payload:@{@"poi": @{
      @"id": poi.uid ?: @"",
      @"name": poi.name ?: @"",
      @"coordinate": @{@"latitude": @(coordinate.latitude), @"longitude": @(coordinate.longitude)}
    }}];
  }
}

- (void)mapView:(MAMapView *)mapView didLongPressedAtCoordinate:(CLLocationCoordinate2D)coordinate {
  [self emit:@"mapLongPress" payload:@{@"coordinate": @{@"latitude": @(coordinate.latitude), @"longitude": @(coordinate.longitude)}}];
}

- (MAAnnotationView *)mapView:(MAMapView *)mapView viewForAnnotation:(id<MAAnnotation>)annotation {
  if ([annotation isKindOfClass:[MAUserLocation class]]) return nil;
  NSString *markerId = objc_getAssociatedObject(annotation, NshmMarkerIdKey);
  UIImage *icon = NshmImageFromDataURI(self.markerIcons[markerId]);
  MAAnnotationView *view;
  if (icon != nil) {
    static NSString *customIdentifier = @"nshm-amap-marker-custom";
    view = [mapView dequeueReusableAnnotationViewWithIdentifier:customIdentifier];
    if (view == nil) view = [[MAAnnotationView alloc] initWithAnnotation:annotation reuseIdentifier:customIdentifier];
    else view.annotation = annotation;
    view.image = icon;
    view.centerOffset = NshmAnchorOffset(self.markerAnchors[markerId], icon.size);
  } else {
    static NSString *reuseIdentifier = @"nshm-amap-marker";
    MAPinAnnotationView *pin = (MAPinAnnotationView *)[mapView dequeueReusableAnnotationViewWithIdentifier:reuseIdentifier];
    if (pin == nil) pin = [[MAPinAnnotationView alloc] initWithAnnotation:annotation reuseIdentifier:reuseIdentifier];
    else pin.annotation = annotation;
    pin.centerOffset = CGPointZero;
    pin.pinColor = MAPinAnnotationColorRed;
    pin.animatesDrop = NO;
    view = pin;
  }
  view.canShowCallout = annotation.title.length > 0 || ((MAPointAnnotation *)annotation).subtitle.length > 0;
  view.draggable = [self.markerDraggable[markerId] boolValue];
  return view;
}

- (void)mapView:(MAMapView *)mapView didSelectAnnotationView:(MAAnnotationView *)view {
  NSString *markerId = objc_getAssociatedObject(view.annotation, NshmMarkerIdKey);
  if (markerId == nil) return;
  CLLocationCoordinate2D coordinate = view.annotation.coordinate;
  [self emit:@"markerPress" payload:@{@"markerId": markerId, @"coordinate": @{@"latitude": @(coordinate.latitude), @"longitude": @(coordinate.longitude)}}];
}

- (void)mapView:(MAMapView *)mapView annotationView:(MAAnnotationView *)view didChangeDragState:(MAAnnotationViewDragState)newState fromOldState:(MAAnnotationViewDragState)oldState {
  if (newState != MAAnnotationViewDragStateStarting && newState != MAAnnotationViewDragStateEnding) return;
  NSString *markerId = objc_getAssociatedObject(view.annotation, NshmMarkerIdKey);
  if (markerId == nil) return;
  CLLocationCoordinate2D coordinate = view.annotation.coordinate;
  NSString *name = newState == MAAnnotationViewDragStateStarting ? @"markerDragStart" : @"markerDragEnd";
  [self emit:name payload:@{@"markerId": markerId, @"coordinate": @{@"latitude": @(coordinate.latitude), @"longitude": @(coordinate.longitude)}}];
}

- (void)invalidate {
  self.invalidated = YES;
  self.callback = NULL;
  self.callbackContext = NULL;
  self.mapView.delegate = nil;
  [self.mapView removeFromSuperview];
  self.mapView = nil;
  self.container = nil;
}

- (void)dealloc {
  [self invalidate];
}

@end

void *NshmAmapCreate(void *context, NshmAmapEventCallback callback) {
  NshmAmapMapView *wrapper = [[NshmAmapMapView alloc] initWithContext:context callback:callback];
  return (__bridge_retained void *)wrapper;
}

void *NshmAmapView(void *wrapper) {
  NshmAmapMapView *map = (__bridge NshmAmapMapView *)wrapper;
  return (__bridge_retained void *)map.container;
}

void NshmAmapSetApiKey(void *wrapper, const char *apiKey) {
  NshmAmapMapView *map = (__bridge NshmAmapMapView *)wrapper;
  map.apiKey = apiKey == NULL ? @"" : [NSString stringWithUTF8String:apiKey];
  map.hasApiKey = YES;
  if (map.apiKey.length > 0) map.keyErrorSent = NO;
  [map ensureMap];
}

void NshmAmapSetPrivacyAccepted(void *wrapper, uint8_t accepted) {
  NshmAmapMapView *map = (__bridge NshmAmapMapView *)wrapper;
  map.privacyAccepted = accepted != 0;
  map.hasPrivacy = YES;
  if (map.privacyAccepted) {
    map.privacyErrorSent = NO;
    [map ensureMap];
    return;
  }
  if (map.mapView) {
    [map emitError:@"ERR_PRIVACY_REQUIRED" message:@"Privacy consent was revoked; the map was destroyed. Remount it after consent."];
    [MAMapView updatePrivacyAgree:AMapPrivacyAgreeStatusNotAgree];
    [AMapServices sharedServices].securityAgree = NO;
    [AMapServices sharedServices].analysisAgree = NO;
    [map invalidate];
    return;
  }
  [map ensureMap];
}

void NshmAmapSetCamera(void *wrapper, double latitude, double longitude, double zoom, uint8_t animated) {
  NshmAmapMapView *map = (__bridge NshmAmapMapView *)wrapper;
  map.cameraCenter = CLLocationCoordinate2DMake(latitude, longitude);
  map.cameraZoom = (CGFloat)zoom;
  map.hasCamera = YES;
  [map ensureMap];
  [map applyCameraAnimated:animated != 0];
}

void NshmAmapSetOptions(void *wrapper, const char *json) {
  NshmAmapMapView *map = (__bridge NshmAmapMapView *)wrapper;
  map.optionsJSON = [NSString stringWithUTF8String:json];
  [map applyOptions];
}

void NshmAmapSetMarkers(void *wrapper, const char *json) {
  NshmAmapMapView *map = (__bridge NshmAmapMapView *)wrapper;
  map.markersJSON = [NSString stringWithUTF8String:json];
  [map applyMarkers];
}

void NshmAmapFitBounds(void *wrapper, double swLatitude, double swLongitude, double neLatitude, double neLongitude, double top, double right, double bottom, double left) {
  NshmAmapMapView *map = (__bridge NshmAmapMapView *)wrapper;
  if (!map.mapView) return;
  CLLocationCoordinate2D center = CLLocationCoordinate2DMake((swLatitude + neLatitude) / 2.0, (swLongitude + neLongitude) / 2.0);
  MACoordinateSpan span = MACoordinateSpanMake(fmax(fabs(neLatitude - swLatitude), 1e-4), fmax(fabs(neLongitude - swLongitude), 1e-4));
  MAMapRect rect = MAMapRectForCoordinateRegion(MACoordinateRegionMake(center, span));
  UIEdgeInsets insets = UIEdgeInsetsMake(top, left, bottom, right);
  [map.mapView setVisibleMapRect:rect edgePadding:insets animated:YES duration:0.3];
}

void NshmAmapDestroy(void *wrapper) {
  NshmAmapMapView *map = (__bridge_transfer NshmAmapMapView *)wrapper;
  [map invalidate];
  map = nil;
}
