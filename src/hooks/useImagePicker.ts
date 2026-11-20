import { useCallback, useState } from 'react';
import { Alert, Linking, PermissionsAndroid, Platform } from 'react-native';
import {
  Asset,
  launchCamera,
  launchImageLibrary,
  CameraOptions,
  ImageLibraryOptions,
} from 'react-native-image-picker';
import { pick, types, errorCodes, isErrorWithCode } from '@react-native-documents/picker';

import { mimeOf } from '@utils/documentUpload';

/**
 * Wraps `react-native-image-picker` with the permission handling and error
 * reporting the screens should not have to repeat.
 */
export type PickedImage = {
  uri: string;
  fileName: string;
  /** Bytes — used for the `842 KB` style captions. */
  fileSize: number;
  type: string;
};

const BASE: CameraOptions & ImageLibraryOptions = {
  mediaType: 'photo',
  quality: 0.8,
  // Documents are read on screen, not printed — cap the long edge so uploads
  // stay small on patchy mobile connections.
  maxWidth: 2000,
  maxHeight: 2000,
};

/**
 * Per-call sizing. A screen that must fit the server's 5 MB cap asks for a
 * smaller long edge; only these fields are taken, so nothing else a caller
 * hands in can reach the picker.
 */
export type PickOptions = Pick<CameraOptions, 'maxWidth' | 'maxHeight' | 'quality'>;

const sized = (options?: PickOptions): CameraOptions & ImageLibraryOptions => ({
  ...BASE,
  maxWidth: options?.maxWidth ?? BASE.maxWidth,
  maxHeight: options?.maxHeight ?? BASE.maxHeight,
  quality: options?.quality ?? BASE.quality,
});

const toPicked = (asset: Asset): PickedImage | null =>
  asset.uri
    ? {
        uri: asset.uri,
        fileName: asset.fileName ?? 'photo.jpg',
        fileSize: asset.fileSize ?? 0,
        type: asset.type ?? 'image/jpeg',
      }
    : null;

/**
 * "Access is off — here is where to turn it on."
 *
 * Once a permission has been refused for good (Android's "Don't ask again",
 * any refusal on iOS) the system never asks again, so a plain "permission
 * needed" left the operator with no way forward from inside the app. Settings
 * is one tap away instead, and a file from the phone is always the fallback.
 */
const offerSettings = (title: string, message: string) => {
  Alert.alert(title, message, [
    { text: 'Not now', style: 'cancel' },
    {
      text: 'Open Settings',
      onPress: () => {
        Linking.openSettings().catch(() => undefined);
      },
    },
  ]);
};

/**
 * Lets the source sheet finish closing before the next thing opens.
 *
 * The sheet is a React Native `Modal` (a native window). Its caller closes it
 * and launches the camera in the same breath, so the camera Activity could
 * start while that window was still being torn down — and on the New
 * Architecture that race could take the app down with it. Two animation frames
 * let React commit the close; the short delay covers the native Modal's own
 * dismissal, so the sheet is gone before the camera opens. Bounded, so it can
 * never hang the camera.
 */
const afterSheetClosed = (): Promise<void> =>
  new Promise(resolve => {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => setTimeout(resolve, 250)),
    );
  });

/** Android needs an explicit runtime CAMERA grant; iOS uses Info.plist. */
const ensureCameraPermission = async (): Promise<boolean> => {
  if (Platform.OS !== 'android') {
    return true;
  }
  const granted = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.CAMERA,
    {
      title: 'Camera access',
      message: 'SMT Admin needs the camera to capture vehicle and driver documents.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    },
  );
  if (granted === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN) {
    offerSettings(
      'Camera blocked',
      'Enable camera access in Settings to take document photos — or choose a photo or file from the phone instead.',
    );
    return false;
  }
  if (granted !== PermissionsAndroid.RESULTS.GRANTED) {
    // Refused this once: the prompt will come back next time, so no Settings.
    Alert.alert(
      'Camera not allowed',
      'Allow camera access when asked to photograph a document, or choose a photo or file from the phone instead.',
    );
    return false;
  }
  return true;
};

/**
 * File picker for document slots.
 *
 * The office attaches papers that arrive as files far more often than it
 * photographs them — an insurance certificate emailed as a PDF, an RC scanned
 * on a flatbed — so a document slot has to accept an existing file and not
 * only the camera.
 */
export const useDocumentPicker = () => {
  const pickDocument = useCallback(async (): Promise<PickedImage[]> => {
    try {
      const results = await pick({
        type: [types.pdf, types.images],
        allowMultiSelection: false,
      });
      return results
        .filter(r => !!r.uri)
        .map(r => {
          /*
           * The type as the file actually is. A missing type used to default
           * to `application/pdf` — so an image some provider could not type
           * went up declared as a PDF, and the server stored it as a `.pdf`
           * that nothing could open. It is read off the name instead.
           */
          const type = mimeOf({ type: r.type, fileName: r.name });
          return {
            uri: r.uri,
            fileName:
              r.name ?? (type === 'application/pdf' ? 'document.pdf' : 'document'),
            fileSize: r.size ?? 0,
            type,
          };
        });
    } catch (err) {
      // Dismissing the picker is a normal outcome, not an error.
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) {
        return [];
      }
      Alert.alert('Could not attach file', 'Please try again.');
      return [];
    }
  }, []);

  return { pickDocument };
};

export const useImagePicker = () => {
  const [isPicking, setIsPicking] = useState(false);

  const handleResult = useCallback(
    (assets: Asset[] | undefined, errorCode?: string, errorMessage?: string) => {
      if (errorCode === 'camera_unavailable') {
        Alert.alert('Camera unavailable', 'No camera found on this device.');
        return [];
      }
      if (errorCode === 'permission') {
        // iOS never asks twice, so the way back is Settings.
        offerSettings(
          'Access needed',
          'Allow SMT Admin to use the camera and photos in Settings to attach documents — or pick a file from the phone instead.',
        );
        return [];
      }
      if (errorCode) {
        Alert.alert('Could not attach photo', errorMessage ?? 'Please try again.');
        return [];
      }
      return (assets ?? []).map(toPicked).filter(Boolean) as PickedImage[];
    },
    [],
  );

  const fromCamera = useCallback(async (options?: PickOptions): Promise<PickedImage[]> => {
    if (!(await ensureCameraPermission())) {
      return [];
    }
    setIsPicking(true);
    try {
      // Let the source sheet finish closing before the camera window opens.
      await afterSheetClosed();
      const res = await launchCamera({ ...sized(options), saveToPhotos: false });
      if (res.didCancel) {
        return [];
      }
      return handleResult(res.assets, res.errorCode, res.errorMessage);
    } catch {
      /*
       * A native launch that rejects — a missing camera Activity, a provider
       * the OEM wired differently — must surface as a message, never as an
       * unhandled rejection that reaches the screen and takes the app with it.
       */
      Alert.alert(
        'Could not open the camera',
        'Please try again, or choose a photo or file from the phone instead.',
      );
      return [];
    } finally {
      setIsPicking(false);
    }
  }, [handleResult]);

  const fromGallery = useCallback(
    async (selectionLimit = 1, options?: PickOptions): Promise<PickedImage[]> => {
      setIsPicking(true);
      try {
        /*
         * Same race the camera guards against: the gallery opens a native
         * window too, and launching it while the source sheet's `Modal` is
         * still being torn down could crash on the New Architecture. The camera
         * path waited and this one did not — which is the kind of difference
         * that shows up as "the gallery crashes on some phones". Wait here too.
         */
        await afterSheetClosed();
        const res = await launchImageLibrary({ ...sized(options), selectionLimit });
        if (res.didCancel) {
          return [];
        }
        return handleResult(res.assets, res.errorCode, res.errorMessage);
      } catch {
        Alert.alert(
          'Could not open the gallery',
          'Please try again, or take a photo or choose a file instead.',
        );
        return [];
      } finally {
        setIsPicking(false);
      }
    },
    [handleResult],
  );

  return { fromCamera, fromGallery, isPicking };
};

/**
 * A caption a driver can read.
 *
 * `react-native-image-picker` names its output
 * `rn_image_picker_lib_temp_9eb47caa-104d-43b0-aa07-e596c87257e5.jpg`, which
 * wrapped across three lines and told nobody anything. A file the driver
 * actually chose keeps its name; a camera temp file is described by size
 * alone.
 */
export const describeFile = (file: {
  fileName: string;
  fileSize: number;
}): string => {
  const size = formatFileSize(file.fileSize);
  const temp = /^rn_image_picker_lib_temp|^image_picker|^[0-9a-f-]{20,}\./i.test(
    file.fileName,
  );
  if (temp || !file.fileName) {
    return size || 'Attached';
  }
  const name =
    file.fileName.length > 22
      ? `${file.fileName.slice(0, 19)}…${file.fileName.slice(-4)}`
      : file.fileName;
  return size ? `${name} · ${size}` : name;
};

/** `842 KB` / `1.2 MB` captions used by the upload tiles. */
export const formatFileSize = (bytes: number): string => {
  if (!bytes) {
    return '';
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};
