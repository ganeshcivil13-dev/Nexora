import { useCallback, useState } from 'react'
import { supabase } from './supabase'

/**
 * Uploads images to permanent cloud storage, inside a folder named
 * after the restaurant so every restaurant's images stay separate.
 */
export function useImageUpload(restaurantId: string | undefined, bucket: 'menu-images' | 'restaurant-logos' = 'menu-images') {
  const [uploading, setUploading] = useState(false)

  const upload = useCallback(
    async (file: File): Promise<{ url: string; error: string | null }> => {
      if (!restaurantId) return { url: '', error: 'Not signed in to a restaurant' }
      if (!file.type.startsWith('image/')) return { url: '', error: 'Please choose an image file.' }
      if (file.size > 5 * 1024 * 1024) return { url: '', error: 'Image must be smaller than 5 MB.' }

      setUploading(true)
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg'
      const path = `${restaurantId}/${bucket === 'restaurant-logos' ? 'logo-' : ''}${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`

      const { error } = await supabase.storage
        .from(bucket)
        .upload(path, file, { contentType: file.type, upsert: false })
      setUploading(false)

      if (error) return { url: '', error: error.message }

      const { data } = supabase.storage.from(bucket).getPublicUrl(path)
      return { url: data.publicUrl, error: null }
    },
    [restaurantId, bucket]
  )

  return { upload, uploading }
}
