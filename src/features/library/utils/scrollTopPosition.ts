export type ScrollTopPositionInput = {
  viewportWidth: number;
  workspaceRight: number;
  buttonWidth: number;
  appGutter: number;
};

/** Center the fixed control in the actual free space to the workspace's right. */
export function getScrollTopRightOffset({
  viewportWidth,
  workspaceRight,
  buttonWidth,
  appGutter,
}: ScrollTopPositionInput): number {
  const freeRightSpace = Math.max(0, viewportWidth - workspaceRight);
  const centeredInset = (freeRightSpace - buttonWidth) / 2;

  // Stay inside the rounded-window gutter, but keep the control in the free
  // margin whenever that space is wide enough for the button.
  return Math.round(Math.max(appGutter, centeredInset));
}
