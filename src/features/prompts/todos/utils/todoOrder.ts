import type { TodoTask } from "../../types";
import { compareCreationTimeNewestFirst, compareOrderKey } from "../../utils/promptOrder";

/** Creation order is independent of edits, progress and priority badges. */
export function compareTodoTasksNewestFirst(left: TodoTask, right: TodoTask): number {
  return compareCreationTimeNewestFirst(left, right) || compareOrderKey(right.orderKey, left.orderKey);
}

export function sortTodoTasksNewestFirst(tasks: readonly TodoTask[]): TodoTask[] {
  return [...tasks].sort(compareTodoTasksNewestFirst);
}
