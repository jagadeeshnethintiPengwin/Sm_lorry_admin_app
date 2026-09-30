import { useCallback, useState } from 'react';
import { Alert, Share } from 'react-native';

import { documentService } from '@services/fleet.service';
import { openExternalUrl } from '@utils/openExternalUrl';
import { isImageDoc } from '@utils/mediaUrl';

/**
 * Open or share one archive document — the eye and the share arrow on the
 * Documents list and the document's own screen.
 *
 * Both go through a signed link (`GET documents/:id/download`): `/uploads` is
 * guarded, and neither the system viewer nor the share target sends a token.
 * A picture opens in the in-app viewer; anything else goes to the phone.
 */
export type OpenableDocument = {
  id: string;
  name?: string | null;
  fileUrl?: string | null;
};

export function useDocumentOpener() {
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ uri: string; title: string } | null>(null);

  const view = useCallback(async (doc: OpenableDocument) => {
    const name = String(doc.name ?? 'Document');
    setOpeningId(doc.id);
    try {
      const url = await documentService.downloadUrl(doc.id);
      if (isImageDoc(doc.fileUrl ?? '', name)) {
        setViewer({ uri: url, title: name });
      } else {
        await openExternalUrl(url);
      }
    } catch (failure) {
      Alert.alert(
        'Could not open it',
        failure instanceof Error ? failure.message : 'That document is not available.',
      );
    } finally {
      setOpeningId(null);
    }
  }, []);

  const share = useCallback(async (doc: OpenableDocument) => {
    const name = String(doc.name ?? 'Document');
    setOpeningId(doc.id);
    try {
      const url = await documentService.downloadUrl(doc.id);
      await Share.share({ url, message: `${name}\n${url}` });
    } catch (failure) {
      Alert.alert(
        'Could not share it',
        failure instanceof Error ? failure.message : 'That document is not available.',
      );
    } finally {
      setOpeningId(null);
    }
  }, []);

  const closeViewer = useCallback(() => setViewer(null), []);

  return { openingId, viewer, view, share, closeViewer };
}
