import { renderForm } from './render-form.js';

// A common bug: allow resubmission when the form has no acknowledgement.
export default function naiveForm(options) {
  return renderForm(options, { retryUnknown: true });
}
