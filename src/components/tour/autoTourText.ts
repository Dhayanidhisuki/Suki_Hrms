/**
 * What Pluto says about a button in the automatic tour, picked from the
 * button's own words. First match wins, so the more specific rules come first.
 */

const RULES: [RegExp, string, string][] = [
  [/template/, '📄', 'Download the blank Excel template. Fill it in, then upload it here.'],
  [/bulk|import|upload/, '📤', 'Upload many records at once from an Excel file.'],
  [/export|excel|download|csv/, '📥', 'Download this data as a file.'],
  [/print/, '🖨️', 'Print this page or the selected records.'],
  [/pdf/, '📄', 'Open or save this as a PDF.'],
  [/request|apply for|raise/, '📝', 'Raises a new request. It goes for approval.'],
  [/^\+|^(add|new|create)\b/, '➕', 'Adds a new record. Fill the form and save.'],
  [/approve/, '✅', 'Approves the selected request.'],
  [/reject|decline/, '❌', 'Rejects the request. You may be asked for a reason.'],
  [/send|mail|notify|remind|share/, '📨', 'Sends it to the people concerned.'],
  [/process|run|generate|calculate|compute|recalc/, '⚙️', 'Runs the calculation for the chosen period.'],
  [/unlock|reopen|unfreeze/, '🔓', 'Opens it again so it can be changed.'],
  [/lock|freeze|finali[sz]e|publish|release|close month/, '🔒', 'Locks it so it can no longer be changed.'],
  [/revert|undo|rollback/, '↩️', 'Undoes the last change.'],
  [/save|update|submit|confirm/, '💾', 'Saves your changes.'],
  [/cancel|discard|close/, '✖️', 'Closes without saving.'],
  [/delete|remove/, '🗑️', 'Removes the record. You are asked to confirm first.'],
  [/edit|modify|change/, '✏️', 'Opens the record so you can change it.'],
  [/view|detail|open|preview|show/, '👁️', 'Shows the full details.'],
  [/refresh|reload|sync|fetch/, '🔄', 'Gets the latest data.'],
  [/reset|clear/, '↩️', 'Puts the choices back to the start.'],
  [/search|find|go\b|apply|load/, '🔍', 'Applies your choices and shows the result.'],
  [/filter/, '🎛️', 'Opens more filters to narrow down the list.'],
  [/column/, '🧱', 'Choose which columns the table shows.'],
  [/back|previous|prev\b/, '⬅️', 'Goes back one step.'],
  [/next|continue|proceed/, '➡️', 'Moves to the next step.'],
  [/copy|duplicate|clone/, '📋', 'Makes a copy you can change.'],
  [/assign|map|link|attach/, '🔗', 'Links records together, for example employees to a policy.'],
  [/history|log|audit|timeline/, '🕘', 'Shows what changed and who changed it.'],
  [/setting|config|setup|customi[sz]e/, '⚙️', 'Opens the settings for this page.'],
  [/select all|check all/, '☑️', 'Selects every row at once.'],
  [/check ?in|check ?out|punch/, '⏱️', 'Records your in or out time.'],
  [/deactivate|disable|archive|inactive/, '📦', 'Turns it off. It stays saved and can be turned on again.'],
  [/activate|enable/, '✅', 'Turns it on.'],
  [/help|guide|info/, '💡', 'Shows help for this page.'],
];

export function explainButton(label: string, hint?: string): { emoji: string; text: string } {
  const l = label.toLowerCase();
  // A tooltip that says more than the label is the best explanation there is.
  if (hint && hint.trim().toLowerCase() !== l && hint.trim().length > label.length + 3) {
    const rule = RULES.find(([re]) => re.test(l));
    return { emoji: rule?.[1] ?? '👉', text: hint.trim() };
  }
  const rule = RULES.find(([re]) => re.test(l));
  if (rule) return { emoji: rule[1], text: rule[2] };
  return { emoji: '👉', text: `Click “${label}” to use this feature.` };
}
