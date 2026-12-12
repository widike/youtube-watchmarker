// Wait for the predecessor without forwarding its failure to an unrelated task.
// Each caller still receives its own operation's result or rejection.
export async function runAfter(previous, task) {
  await previous?.catch(() => {});
  return task();
}
