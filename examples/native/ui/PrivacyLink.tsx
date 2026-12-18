import { Text } from "nsh";
import { Link } from "nsh/base";

export function PrivacyLink() {
  return (
    <Link
      href="https://lbs.amap.com/home/privacy/"
      class="self-start rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
    >
      <Text class="text-base text-primary underline hover:opacity-80 active:opacity-70">高德隐私权政策</Text>
    </Link>
  );
}
