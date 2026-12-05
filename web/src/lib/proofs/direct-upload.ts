import type { UploadTicket } from './proof-types.ts';

export function uploadDirect(ticket: UploadTicket, file: File, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const body = new FormData();

    for (const [name, value] of Object.entries(ticket.fields)) {
      body.append(name, value);
    }

    body.append('file', file);

    request.upload.onprogress = (event): void => {
      if (event.lengthComputable) {
        onProgress(event.loaded / event.total);
      }
    };
    request.onload = (): void => {
      if (request.status >= 200 && request.status < 300) {
        resolve();
      } else {
        reject(new Error('upload_failed'));
      }
    };

    const fail = (): void => reject(new Error('upload_failed'));

    request.onerror = fail;
    request.onabort = fail;
    request.ontimeout = fail;

    request.open('POST', ticket.url);
    request.send(body);
  });
}
