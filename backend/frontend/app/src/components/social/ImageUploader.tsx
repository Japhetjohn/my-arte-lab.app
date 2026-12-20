import { useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { X, Image as ImageIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ImageUploadItem {
  id: string;
  file?: File;
  url: string;
  isUploading?: boolean;
}

interface ImageUploaderProps {
  images: ImageUploadItem[];
  onImagesChange: (images: ImageUploadItem[]) => void;
  maxImages?: number;
  maxSizeMB?: number;
  className?: string;
  title?: string;
}

export function ImageUploader({
  images,
  onImagesChange,
  maxImages = 5,
  maxSizeMB = 20,
  className,
}: ImageUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleFileSelection = (files: FileList | File[]) => {
    setErrorMessage(null);
    const fileArray = Array.from(files);
    
    if (images.length + fileArray.length > maxImages) {
      setErrorMessage(`You can upload a maximum of ${maxImages} images (${images.length} already selected).`);
      return;
    }

    const validNewItems: ImageUploadItem[] = [];

    for (const file of fileArray) {
      // Validate file type
      const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      if (!validTypes.includes(file.type.toLowerCase())) {
        setErrorMessage(`"${file.name}" is not supported. Use JPG, JPEG, PNG, or WEBP.`);
        continue;
      }

      // Validate file size
      const maxBytes = maxSizeMB * 1024 * 1024;
      if (file.size > maxBytes) {
        setErrorMessage(`"${file.name}" exceeds the maximum allowed size of ${maxSizeMB} MB.`);
        continue;
      }

      // Create preview URL
      const previewUrl = URL.createObjectURL(file);
      validNewItems.push({
        id: `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
        file,
        url: previewUrl,
      });
    }

    if (validNewItems.length > 0) {
      onImagesChange([...images, ...validNewItems]);
    }
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      handleFileSelection(e.dataTransfer.files);
    }
  };

  const handleRemove = (idToRemove: string, e: MouseEvent) => {
    e.stopPropagation();
    const updated = images.filter((img) => img.id !== idToRemove);
    onImagesChange(updated);
    if (errorMessage) setErrorMessage(null);
  };

  return (
    <div className={cn('transition-all', className)} data-testid="image-uploader">
      <p className="text-[14px] text-gray-500 dark:text-[#71767b]">
        {images.length} of {maxImages} photos
      </p>

      {errorMessage && (
        <p role="alert" className="mt-3 p-3 rounded-[14px] bg-red-50 dark:bg-red-950/40 text-[14px] text-red-700 dark:text-red-300">
          {errorMessage}
        </p>
      )}

      {images.length < maxImages && (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          aria-label="Add photos"
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              fileInputRef.current?.click();
            }
          }}
          className={cn(
            'mt-3 rounded-[18px] py-9 px-6 text-center cursor-pointer flex flex-col items-center justify-center outline-none transition-colors',
            isDragging ? 'bg-purple-50 dark:bg-purple-950/40' : 'bg-black/[0.04] dark:bg-[#202327] hover:bg-black/[0.06] dark:hover:bg-[#26292d]'
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/jpg"
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                handleFileSelection(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <span className="w-12 h-12 rounded-full bg-white dark:bg-[#26292d] text-[#9747FF] flex items-center justify-center">
            <ImageIcon className="w-6 h-6" />
          </span>
          <p className="mt-3 text-[16px] font-medium text-[#111827] dark:text-[#e7e9ea]">Add photos</p>
          <p className="mt-1 text-[14px] text-gray-500 dark:text-[#71767b]">JPG, PNG or WEBP, up to {maxSizeMB} MB</p>
        </div>
      )}

      {images.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 mt-4">
          {images.map((item, index) => (
            <div key={item.id} className="relative aspect-square rounded-[14px] overflow-hidden bg-black/[0.04] dark:bg-[#202327]">
              <img src={item.url} alt={`Photo ${index + 1}`} className="w-full h-full object-cover" />
              <button
                type="button"
                onClick={(e) => handleRemove(item.id, e)}
                className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-black/60 text-white flex items-center justify-center cursor-pointer"
                aria-label={`Remove photo ${index + 1}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
