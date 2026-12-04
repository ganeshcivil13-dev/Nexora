import { useCallback, useState } from 'react'
import { services } from '../services'
import type { ImageBucket } from '../services/contracts'

/**
 * Uploads images to permanent cloud storage, inside a folder named
 * after the restaurant so every restaurant's images stay separate.
 */
export function useImageUpload(restaurantId: string | undefined, bucket: ImageBucket = 'menu-images') {
  const [uploading, setUploading] = useState(false)

  const upload = useCallback(
    async (file: File): Promise<{ url: string; error: string | null }> => {
      if (!restaurantId) return { url: '', error: 'Not signed in to a restaurant' }
      if (!file.type.startsWith('image/')) return { url: '', error: 'Please choose an image file.' }
      if (file.size > 5 * 1024 * 1024) return { url: '', error: 'Image must be smaller than 5 MB.' }

      setUploading(true)
      try {
        const result = await services.images.upload(restaurantId, file, bucket)
        if (result.error !== null) return { url: '', error: result.error }
        return { url: result.data, error: null }
      } finally {
        setUploading(false)
      }
    },
    [restaurantId, bucket]
  )

  return { upload, uploading }
}
