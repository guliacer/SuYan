import { compareTodoTasksNewestFirst } from "./todoOrder";
import type { TodoTask } from "../../types";
import { dateKeyFromTodoValue, getTodoPlannedDate, localDateKey } from "./todoDate";
import { isTodoOverdue } from "./todoProgress";

/** A day-level view: cancelled and archived tasks never inflate today's workload. */
export function selectTodoToday(tasks: readonly TodoTask[], now = new Date()) {
  const today = localDateKey(now);
  const active = tasks.filter((task) => !task.archived && task.status !== "cancelled");
  const open = active.filter((task) => task.status !== "completed");
  const plannedToday = (task: TodoTask) => getTodoPlannedDate(task) === today || dateKeyFromTodoValue(task.deadlineAt ?? task.dueAt) === today;
  const sort = compareTodoTasksNewestFirst;
  const todayTasks = open.filter(plannedToday).sort(sort);
  const completed = active.filter((task) => task.status === "completed" && (plannedToday(task) || dateKeyFromTodoValue(task.completedAt) === today)).sort(sort);
  const overdue = open.filter((task) => !plannedToday(task) && isTodoOverdue(task, now)).sort(sort);
  const unscheduled = open.filter((task) => !getTodoPlannedDate(task) && !task.deadlineAt && !task.dueAt).sort(sort);
  const total = todayTasks.length + completed.length;
  return { todayTasks, completed, overdue, unscheduled, total, completedPercent: total ? Math.round(completed.length / total * 100) : 0 };
}
