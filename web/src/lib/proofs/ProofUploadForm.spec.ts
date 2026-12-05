import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { Mock } from 'vitest';
import type { ApiResult } from '../results/api-result.ts';
import ProofUploadForm from './ProofUploadForm.svelte';
import type { ProofApi } from './proof-api.ts';
import type { ConfirmProofResponse, UploadTicket } from './proof-types.ts';

vi.mock('./direct-upload.ts', () => ({ uploadDirect: vi.fn() }));

const { uploadDirect } = await import('./direct-upload.ts');

const TICKET: UploadTicket = {
  key: 'sponsorship-proofs/a1/x.mp4',
  url: 'https://bucket.test',
  fields: {},
  expiresAt: '2026-12-05T12:15:00.000Z',
};
const TICKET_RESULT: ApiResult<UploadTicket> = { ok: true, value: TICKET };
const CONFIRMED: ApiResult<ConfirmProofResponse> = { ok: true, value: { status: 'PENDING', submittedAt: 'now' } };

function mediaFile(type: string, size = 100): File {
  const file = new File(['x'], 'proof', { type });

  Object.defineProperty(file, 'size', { value: size });

  return file;
}

describe('ProofUploadForm', () => {
  let requestUpload: Mock<ProofApi['requestUpload']>;
  let confirm: Mock<ProofApi['confirm']>;
  let onSubmitted: Mock<() => void>;
  let calls: string[];

  async function pick(file: File): Promise<ReturnType<typeof userEvent.setup>> {
    const user = userEvent.setup({ applyAccept: false });

    await user.upload(screen.getByLabelText(/photo or video/i), file);

    return user;
  }

  beforeEach(() => {
    calls = [];
    requestUpload = vi.fn(async () => {
      calls.push('request');

      return TICKET_RESULT;
    });
    confirm = vi.fn(async () => {
      calls.push('confirm');

      return CONFIRMED;
    });
    onSubmitted = vi.fn();
    vi.mocked(uploadDirect).mockReset();
    vi.mocked(uploadDirect).mockImplementation(async (_ticket, _file, onProgress) => {
      calls.push('upload');
      onProgress(0.5);
    });

    const api: ProofApi = { listOwn: vi.fn(), requestUpload, confirm };

    render(ProofUploadForm, { auctionId: 'a1', api, onSubmitted });
  });

  describe('when the file type is not allowed', () => {
    it('shows a message and never calls the api', async () => {
      const user = await pick(mediaFile('application/pdf'));

      expect(screen.getByRole('alert')).toHaveTextContent(/JPEG, PNG or WebP/);

      await user.click(screen.getByRole('button', { name: /upload proof/i }));

      expect(requestUpload).not.toHaveBeenCalled();
    });
  });

  describe('when the file is too large', () => {
    it('shows the size message', async () => {
      await pick(mediaFile('image/jpeg', 11 * 1_048_576));

      expect(screen.getByRole('alert')).toHaveTextContent(/too large/i);
    });
  });

  describe('when no file is chosen', () => {
    it('asks for a file without calling the api', async () => {
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: /upload proof/i }));

      expect(screen.getByRole('alert')).toHaveTextContent(/choose a photo or video/i);
      expect(requestUpload).not.toHaveBeenCalled();
    });
  });

  describe('when the upload succeeds', () => {
    it('requests, uploads and confirms in order', async () => {
      const user = await pick(mediaFile('video/mp4', 5_000));

      await user.click(screen.getByRole('button', { name: /upload proof/i }));

      await waitFor(() => expect(onSubmitted).toHaveBeenCalledTimes(1));
      expect(calls).toEqual(['request', 'upload', 'confirm']);
      expect(requestUpload).toHaveBeenCalledWith('a1', { contentType: 'video/mp4', sizeBytes: 5_000 });
      expect(confirm).toHaveBeenCalledWith('a1', TICKET.key);
    });
  });

  describe('when the presign request fails', () => {
    beforeEach(() => {
      requestUpload.mockResolvedValueOnce({ ok: false, status: 409, code: 'proof_deadline_passed' });
    });

    it('shows the message, skips the upload and allows a retry', async () => {
      const user = await pick(mediaFile('image/png'));

      await user.click(screen.getByRole('button', { name: /upload proof/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/deadline/i);
      expect(uploadDirect).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: /upload proof/i }));

      await waitFor(() => expect(onSubmitted).toHaveBeenCalledTimes(1));
      expect(requestUpload).toHaveBeenCalledTimes(2);
    });
  });

  describe('when the storage upload fails', () => {
    it('shows the upload message and does not confirm', async () => {
      vi.mocked(uploadDirect).mockRejectedValueOnce(new Error('upload_failed'));

      const user = await pick(mediaFile('image/png'));

      await user.click(screen.getByRole('button', { name: /upload proof/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/upload did not finish/i);
      expect(confirm).not.toHaveBeenCalled();
    });
  });

  describe('when the confirm step fails', () => {
    it('shows the mapped message and does not call onSubmitted', async () => {
      confirm.mockResolvedValueOnce({ ok: false, status: 409, code: 'proof_state_changed' });

      const user = await pick(mediaFile('image/png'));

      await user.click(screen.getByRole('button', { name: /upload proof/i }));

      expect(await screen.findByRole('alert')).toHaveTextContent(/changed while you were uploading/i);
      expect(onSubmitted).not.toHaveBeenCalled();
    });
  });

  describe('while the upload is in flight', () => {
    it('disables the button and shows progress', async () => {
      let release: () => void = () => undefined;

      vi.mocked(uploadDirect).mockImplementationOnce(async (_ticket, _file, onProgress) => {
        onProgress(0.5);
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      });

      const user = await pick(mediaFile('image/png'));

      await user.click(screen.getByRole('button', { name: /upload proof/i }));

      const button = await screen.findByRole('button', { name: /uploading/i });

      expect(button).toBeDisabled();
      expect(screen.getByRole('progressbar')).toHaveAttribute('value', '0.5');

      release();
      await waitFor(() => expect(onSubmitted).toHaveBeenCalled());
    });
  });
});
