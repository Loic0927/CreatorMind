import { fireEvent, render } from "@testing-library/react-native";
import { PlatformNavigator } from "./PlatformNavigator";

describe("PlatformNavigator", () => {
  it("switches from Instagram to TikTok without mixing platform state", async () => {
    const onChange = jest.fn();
    const view = await render(<PlatformNavigator value="Instagram" onChange={onChange} />);

    expect(view.getByRole("tab", { name: "Instagram" }).props.accessibilityState).toEqual({ selected: true });
    expect(view.getByRole("tab", { name: "TikTok" }).props.accessibilityState).toEqual({ selected: false });

    fireEvent.press(view.getByRole("tab", { name: "TikTok" }));

    expect(onChange).toHaveBeenCalledWith("TikTok");
  });
});
