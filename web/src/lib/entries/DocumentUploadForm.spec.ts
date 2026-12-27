import { render, screen, waitFor } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'svelte';
import DocumentUploadForm from './DocumentUploadForm.svelte';

type Props = ComponentProps<typeof DocumentUploadForm>;

function props(overrides: Partial<Props> = {}): Props {
  return {
    upload: vi
      .fn()
      .mockResolvedValue({ ok: true, value: { raceEntryId: 'e1', verificationStatus: 'PENDING', submittedAt: 'x' } }),
    onuploaded: vi.fn(),
    onblocked: vi.fn(),
    ...overrides,
  };
}

const png = (): File => new File(['abc'], 'bib.png', { type: 'image/png' });

async function chooseFile(file: File): Promise<void> {
  await userEvent.setup({ applyAccept: false }).upload(screen.getByLabelText('Photo or PDF'), file);
}

describe('DocumentUploadForm', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn().mockReturnValue('blob:preview');
    URL.revokeObjectURL = vi.fn();
  });

  describe('when an image is chosen', () => {
    it('shows an image preview and a replace button', async () => {
      render(DocumentUploadForm, props());
      await chooseFile(png());

      expect(await screen.findByAltText('Preview of bib.png')).toHaveAttribute('src', 'blob:preview');
      expect(screen.getByRole('button', { name: 'Replace file' })).toBeInTheDocument();
    });

    it('revokes the object URL when the file is replaced', async () => {
      render(DocumentUploadForm, props());
      await chooseFile(png());
      await userEvent.setup().click(await screen.findByRole('button', { name: 'Replace file' }));

      await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview'));
      expect(screen.getByLabelText('Photo or PDF')).toHaveFocus();
    });
  });

  describe('when a PDF is chosen', () => {
    it('shows the file name and size instead of an image', async () => {
      render(DocumentUploadForm, props());
      await chooseFile(new File(['abc'], 'entry.pdf', { type: 'application/pdf' }));

      expect(await screen.findByText(/entry\.pdf/)).toBeInTheDocument();
      expect(screen.getByText('PDF document')).toBeInTheDocument();
      expect(screen.queryByRole('img')).toBeNull();
    });
  });

  describe('when the file type is not supported', () => {
    it('shows an inline error and no preview', async () => {
      render(DocumentUploadForm, props());
      await chooseFile(new File(['abc'], 'bib.gif', { type: 'image/gif' }));

      expect(await screen.findByText('Use a JPEG, PNG, WebP or PDF file.')).toBeInTheDocument();
      expect(screen.getByLabelText('Photo or PDF')).toHaveAccessibleDescription(/Use a JPEG, PNG, WebP or PDF file\./);
      expect(screen.queryByRole('button', { name: 'Replace file' })).toBeNull();
    });
  });

  describe('when the file is too large', () => {
    it('shows the size error', async () => {
      const big = png();

      Object.defineProperty(big, 'size', { value: 10_485_761 });
      render(DocumentUploadForm, props());
      await chooseFile(big);

      expect(await screen.findByText(/larger than 10 MB/)).toBeInTheDocument();
    });
  });

  describe('when submitting without a file or bib', () => {
    it('shows both errors, focuses the first and does not upload', async () => {
      const upload = vi.fn();

      render(DocumentUploadForm, props({ upload }));
      await userEvent.setup().click(screen.getByRole('button', { name: 'Send document' }));

      expect(screen.getByText('Enter the number on your bib or entry confirmation.')).toBeInTheDocument();
      expect(screen.getByText('Choose a file to upload.')).toBeInTheDocument();
      expect(screen.getByLabelText('Photo or PDF')).toHaveFocus();
      expect(upload).not.toHaveBeenCalled();
    });
  });

  describe('when the upload succeeds', () => {
    it('sends the trimmed bib and file and reports success', async () => {
      const upload = vi
        .fn()
        .mockResolvedValue({ ok: true, value: { raceEntryId: 'e1', verificationStatus: 'PENDING', submittedAt: 'x' } });
      const onuploaded = vi.fn();
      const user = userEvent.setup({ applyAccept: false });

      render(DocumentUploadForm, props({ upload, onuploaded }));
      await user.type(screen.getByLabelText('Bib number'), ' B-7 ');
      await user.upload(screen.getByLabelText('Photo or PDF'), png());
      await user.click(screen.getByRole('button', { name: 'Send document' }));

      await waitFor(() => expect(onuploaded).toHaveBeenCalled());
      expect(upload).toHaveBeenCalledWith(expect.objectContaining({ bibNumber: 'B-7', file: expect.any(File) }));
    });
  });

  describe('when the upload is in progress', () => {
    it('shows progress and disables the form', async () => {
      let report: (fraction: number) => void = () => {};
      const upload = vi.fn().mockImplementation(({ onProgress }: { onProgress: (fraction: number) => void }) => {
        report = onProgress;

        return new Promise(() => {});
      });
      const user = userEvent.setup({ applyAccept: false });

      render(DocumentUploadForm, props({ upload }));
      await user.type(screen.getByLabelText('Bib number'), 'B-7');
      await user.upload(screen.getByLabelText('Photo or PDF'), png());
      await user.click(screen.getByRole('button', { name: 'Send document' }));
      report(0.4);

      expect(await screen.findByText('Uploading... 40%')).toBeInTheDocument();
      expect(screen.getByRole('progressbar', { name: 'Upload progress' })).toHaveAttribute('value', '0.4');
      expect(screen.getByRole('button', { name: 'Uploading...' })).toBeDisabled();
      expect(screen.getByLabelText('Bib number')).toBeDisabled();
    });
  });

  describe('when the server rejects the upload', () => {
    it('shows the message in an alert and keeps the file', async () => {
      const upload = vi.fn().mockResolvedValue({ ok: false, status: 400, code: 'document_type_unsupported' });
      const user = userEvent.setup({ applyAccept: false });

      render(DocumentUploadForm, props({ upload }));
      await user.type(screen.getByLabelText('Bib number'), 'B-7');
      await user.upload(screen.getByLabelText('Photo or PDF'), png());
      await user.click(screen.getByRole('button', { name: 'Send document' }));

      expect(await screen.findByRole('alert')).toHaveTextContent('Use a JPEG, PNG, WebP or PDF file.');
      expect(screen.getByRole('button', { name: 'Replace file' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Send document' })).toBeEnabled();
    });
  });

  describe('when the entry cannot take uploads any more', () => {
    it('tells the parent it is blocked', async () => {
      const upload = vi.fn().mockResolvedValue({ ok: false, status: 409, code: 'race_already_started' });
      const onblocked = vi.fn();
      const user = userEvent.setup({ applyAccept: false });

      render(DocumentUploadForm, props({ upload, onblocked }));
      await user.type(screen.getByLabelText('Bib number'), 'B-7');
      await user.upload(screen.getByLabelText('Photo or PDF'), png());
      await user.click(screen.getByRole('button', { name: 'Send document' }));

      await waitFor(() => expect(onblocked).toHaveBeenCalledWith('race_already_started'));
    });
  });

  describe('when replacing a rejected document', () => {
    it('uses replacement wording', () => {
      render(DocumentUploadForm, props({ replacing: true }));

      expect(screen.getByRole('heading', { name: 'Upload a new document' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Send new document' })).toBeInTheDocument();
    });
  });

  describe('when an initial bib number is given', () => {
    it('prefills it once and lets the user clear and retype', async () => {
      const user = userEvent.setup();

      render(DocumentUploadForm, props({ initialBib: 'B-1' }));

      const input = screen.getByLabelText('Bib number');

      expect(input).toHaveValue('B-1');

      await user.clear(input);

      expect(input).toHaveValue('');

      await user.type(input, 'B-22');

      expect(input).toHaveValue('B-22');
    });
  });
});
