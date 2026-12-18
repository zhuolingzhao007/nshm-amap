import { Text, View } from "nsh";
import { Button } from "./Button";
import { PrivacyLink } from "./PrivacyLink";

export function Consent(props: { onAccept: () => void }) {
  return (
    <View class="flex-1 items-center justify-center p-6">
      <View class="max-w-md gap-5">
        <Text role="header" class="text-2xl font-semibold text-foreground">高德地图</Text>
        <Text class="text-base text-muted-foreground">
          地图 SDK 会在你同意后加载。当前配置是测试占位 Key，正式使用请替换为你自己的高德 Key，并确认包名、Bundle ID 和域名配置。
        </Text>
        <PrivacyLink />
        <Button label="同意并显示地图" testID="accept-privacy" onPress={props.onAccept} />
      </View>
    </View>
  );
}
