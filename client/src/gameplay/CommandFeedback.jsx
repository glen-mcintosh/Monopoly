import React from 'react';
export default function CommandFeedback({ action }) {
  return <div className="command-feedback">
    {action.error && <p role="alert">{action.error}</p>}
    {action.command?.status === 'uncertain' && <>
      <p>Outcome not confirmed. Retry checks the original request; it does not choose another roll.</p>
      {action.command.attempts >= 3 && <p>Retry limit reached. Stop waiting and synchronize before choosing another action.</p>}
      <button type="button" onClick={action.retry} disabled={!action.canRetry}>Retry action</button>
    </>}
    {action.needsSync && <button type="button" onClick={action.synchronize}>Synchronize actions</button>}
    {action.command && <button type="button" onClick={action.cancel}>Stop waiting</button>}
  </div>;
}
