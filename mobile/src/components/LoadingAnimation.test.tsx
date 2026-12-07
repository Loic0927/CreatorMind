import { act, render } from "@testing-library/react-native";
import { AccessibilityInfo, StyleSheet } from "react-native";
import { LoadingAnimation } from "./LoadingAnimation";

it("cycles the ten frames every 100 ms and clears the timer when unmounted", async () => {
  jest.useFakeTimers();
  const motion = jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false);
  const setTimer = jest.spyOn(globalThis, "setInterval");
  const clearTimer = jest.spyOn(globalThis, "clearInterval");
  try {
    const view = await render(<LoadingAnimation label="Preparing your insights" />);
    const visibleFrame = () =>
      view
        .getAllByTestId("loading-frame", { includeHiddenElements: true })
        .findIndex((image) => StyleSheet.flatten(image.props.style).opacity === 1);
    expect(view.getByRole("progressbar", { name: "Preparing your insights" })).toBeTruthy();
    expect(visibleFrame()).toBe(0);
    await act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(visibleFrame()).toBe(1);
    await act(() => {
      jest.advanceTimersByTime(800);
    });
    expect(visibleFrame()).toBe(9);
    await act(() => {
      jest.advanceTimersByTime(100);
    });
    expect(visibleFrame()).toBe(0);
    const timerIndex = setTimer.mock.calls.findIndex(([, delay]) => delay === 50);
    expect(timerIndex).toBeGreaterThanOrEqual(0);
    await view.unmount();
    expect(clearTimer).toHaveBeenCalledWith(setTimer.mock.results[timerIndex].value);
  } finally {
    setTimer.mockRestore();
    clearTimer.mockRestore();
    motion.mockRestore();
    jest.useRealTimers();
  }
});
