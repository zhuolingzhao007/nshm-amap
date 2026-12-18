import { Text } from "nsh";
import { Button as BaseButton } from "nsh/base";

export function Button(props: {
  label: string;
  onPress: () => void;
  variant?: "primary" | "secondary";
  disabled?: boolean;
  testID?: string;
}) {
  const secondary = props.variant === "secondary";
  return (
    <BaseButton
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      testID={props.testID}
      class={`min-h-12 items-center justify-center self-start rounded-(--radius) px-5 py-3 transition duration-150 active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-40 ${secondary ? "border border-border bg-background hover:bg-muted active:bg-muted" : "bg-primary hover:bg-primary/90 active:bg-primary/80"}`}
    >
      <Text class={`text-base font-semibold ${secondary ? "text-foreground" : "text-primary-foreground"}`}>{props.label}</Text>
    </BaseButton>
  );
}
