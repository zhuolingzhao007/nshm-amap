#import <UIKit/UIKit.h>
#include <stdint.h>

typedef void (*NshmAmapEventCallback)(void *context, const char *name, const char *json);

void *NshmAmapCreate(void *context, NshmAmapEventCallback callback);
void *NshmAmapView(void *wrapper);
void NshmAmapSetApiKey(void *wrapper, const char *apiKey);
void NshmAmapSetPrivacyAccepted(void *wrapper, uint8_t accepted);
void NshmAmapSetCamera(void *wrapper, double latitude, double longitude, double zoom, uint8_t animated);
void NshmAmapSetOptions(void *wrapper, const char *json);
void NshmAmapSetMarkers(void *wrapper, const char *json);
void NshmAmapFitBounds(void *wrapper, double swLatitude, double swLongitude, double neLatitude, double neLongitude, double top, double right, double bottom, double left);
void NshmAmapDestroy(void *wrapper);
