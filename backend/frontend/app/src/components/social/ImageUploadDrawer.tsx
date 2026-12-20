import { ActionScreen } from '@/components/booking/BookingScreen';
import { PRIMARY_BUTTON } from '@/components/booking/bookingStyles';
import { MAX_POST_MEDIA, MAX_PHOTO_MB } from '@/lib/media';
import { ImageUploader, type ImageUploadItem } from './ImageUploader';

interface ImageUploadDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  images: ImageUploadItem[];
  onImagesChange: (images: ImageUploadItem[]) => void;
  maxImages?: number;
  maxSizeMB?: number;
}

/** Add photos and videos to a post: a full page on phones, a popup on desktop. */
export function ImageUploadDrawer({ isOpen, onClose, images, onImagesChange, maxImages = MAX_POST_MEDIA, maxSizeMB = MAX_PHOTO_MB }: ImageUploadDrawerProps) {
  return (
    <ActionScreen
      open={isOpen}
      onClose={onClose}
      title="Photos and videos"
      testId="add-photos"
      footer={
        <button type="button" onClick={onClose} className={PRIMARY_BUTTON}>
          {images.length ? `Done (${images.length})` : 'Done'}
        </button>
      }
    >
      <ImageUploader images={images} onImagesChange={onImagesChange} maxImages={maxImages} maxSizeMB={maxSizeMB} />
    </ActionScreen>
  );
}
