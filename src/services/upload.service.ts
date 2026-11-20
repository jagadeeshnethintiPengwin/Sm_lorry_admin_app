import { ApiError, API_ORIGIN, apiClient } from './api.client';
import { prepareForUpload } from './image';

/**
 * Sending a picked file to the server.
 *
 * Every document slot in this app used to record a made-up filename —
 * `photo.jpg`, `scan.jpg`, `RC-photo.jpg` and a fabricated `1.2 MB` — chosen
 * by the screen the moment the source sheet was tapped. No picker ever opened,
 * no bytes ever moved, and the tile turned gold regardless. A vehicle could be
 * added to the fleet claiming an RC and an insurance certificate were on file
 * when nothing had been attached at all.
 *
 * This is the part that was missing between the picker and the document
 * record: the bytes go up, and the URL that comes back is what belongs in
 * `fileUrl`.
 */

export type UploadedFile = {
  url: string;
  filename: string;
  size: number;
  mimetype: string;
};

/** What the picker hands over — the shape of `PickedImage`. */
export type Uploadable = {
  uri: string;
  fileName: string;
  type: string;
};

export type UploadOptions = {
  /**
   * How much of the file has gone up, 0–1. React Native's XHR reports upload
   * progress, so a 4 MB scan on a slow connection shows a bar that moves
   * rather than a spinner that might have stalled.
   */
  onProgress?: (fraction: number) => void;
  /**
   * What the file is — `POST /uploads?kind=`. The server decides from this
   * whether the file is a paper, kept off the public file domain and handed
   * out only as a signed link: any kind except a picture-for-show (`AVATAR`,
   * `PHOTO_PROFILE`, `PROFILE`, `NOTIFICATION`, `ILLUSTRATION`) is private.
   *
   * Without it an office upload keeps the server's old default — public — so
   * a licence, Aadhaar, RC or POD scan filed from this app should name its
   * kind (`DL`, `AADHAAR`, `RC`, `POD`…). Left out, nothing is sent and the
   * request is exactly what it always was.
   */
  kind?: string;
};

export const uploadService = {
  /**
   * `POST /uploads` — stores one file and answers with its URL.
   *
   * Two things here are easy to get wrong and both fail quietly.
   *
   * The address is the API root rather than the `admin/v1` surface the rest of
   * this client talks to: uploads are shared by all three apps. So it is given
   * as an absolute URL, which axios uses in place of the `baseURL`.
   *
   * And `Content-Type` must be left for the runtime to fill in. A multipart
   * body is split on a boundary string that only the sender can generate, and
   * this client sets `application/json` on every request by default — which
   * would arrive as a body the server cannot parse and a "no file received"
   * that names nothing.
   */
  async upload(original: Uploadable, options?: UploadOptions): Promise<UploadedFile> {
    const onProgress = options?.onProgress;
    const kind = options?.kind?.trim();
    /*
     * Shrink and re-encode before sending. A raw camera frame or a large scan
     * chosen through the document picker is both slow to upload and — decoded
     * at full resolution — enough to OOM-crash a memory-tight phone the instant
     * a document is attached. `prepareForUpload` caps it to a screen-sized JPEG
     * and never throws, falling back to the original if it cannot. A PDF passes
     * through untouched.
     */
    const file = await prepareForUpload(original);
    /*
     * Built fresh for every send. A `FormData`'s file parts are consumed once
     * it has been posted, so a retry needs its own — and a retry is exactly
     * what can be needed here: the fifteen-minute access token may expire on
     * this very call. The client refreshes it on the 401, but it cannot replay
     * a multipart body, so the first attempt surfaces the 401 and we resend
     * once, now that the token has been renewed. This is why an upload used to
     * fail the first time and succeed on the second — the retry is now here
     * rather than in the operator's hands.
     */
    const send = () => {
      const form = new FormData();
      /*
       * React Native's `FormData` takes this shape rather than a `Blob`; the
       * cast is what the platform's own types require here.
       */
      form.append('file', {
        uri: file.uri,
        name: file.fileName,
        type: file.type,
      } as unknown as Blob);

      return apiClient.post<UploadedFile>(`${API_ORIGIN}/uploads`, form, {
        ...(kind ? { params: { kind } } : {}),
        // Undefined, not omitted: this deletes the client's JSON default so
        // the runtime can write the boundary in.
        headers: { 'Content-Type': undefined },
        // A scan over a patchy office connection needs longer than a JSON call.
        timeout: 60_000,
        onUploadProgress: onProgress
          ? event => {
              const fraction =
                event.progress ??
                (event.total ? event.loaded / event.total : undefined);
              if (fraction !== undefined && Number.isFinite(fraction)) {
                onProgress(Math.min(1, Math.max(0, fraction)));
              }
            }
          : undefined,
      });
    };

    try {
      const { data } = await send();
      return data;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        const { data } = await send();
        return data;
      }
      throw err;
    }
  },
};
