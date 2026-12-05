const MESSAGES: Record<string, string> = {
  auction_not_found: 'We could not find that sponsorship on your account.',
  athlete_banned: 'This account is suspended.',
  proof_not_awaiting: 'This sponsorship is not waiting for proof.',
  race_not_started: 'The race has not started yet. You can upload proof once it has.',
  proof_deadline_passed: 'The deadline for this proof has passed.',
  proof_already_approved: 'This proof is already approved and cannot be replaced.',
  proof_media_type_unsupported: 'Use a JPEG, PNG or WebP photo, or an MP4 or MOV video.',
  proof_media_too_large: 'That file is too large. Photos can be up to 10 MB and videos up to 150 MB.',
  proof_key_invalid: 'The upload could not be matched. Choose the file and try again.',
  proof_object_missing: 'The upload did not finish. Choose the file and try again.',
  proof_state_changed: 'This proof changed while you were uploading. Reload the page and try again.',
  validation_failed: 'Check the file and try again.',
  not_authenticated: 'Sign in again to continue.',
  upload_failed: 'The upload did not finish. Check your connection and try again.',
  request_failed: 'We could not reach the server. Check your connection and try again.',
};

export function proofErrorMessage(code: string, status?: number): string {
  if (status === 429) {
    return 'Too many attempts. Wait a minute and try again.';
  }

  return MESSAGES[code] ?? 'Something went wrong. Try again.';
}
