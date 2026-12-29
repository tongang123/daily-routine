/**
 * Lets the auth layer run a task registered by the push layer (unsubscribing this
 * browser and deleting its server row) before the session token is revoked.
 */
type LogoutTask = () => Promise<void>;

let currentTask: LogoutTask | null = null;

export function setLogoutTask(task: LogoutTask | null): void {
  currentTask = task;
}

export async function runLogoutTasks(): Promise<void> {
  if (!currentTask) {
    return;
  }
  try {
    await currentTask();
  } catch {
    // Leaving the device signed out matters more than cleaning up push; never block logout.
  }
}
