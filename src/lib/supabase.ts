import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
  },
})

export type Restaurant = {
  id: string
  owner_id: string
  name: string
  owner_name: string
  email: string
  mobile: string
  address: string
  logo_url: string
  gst_number: string
  opening_hours: string
  created_at: string
}

export type MenuCategory = {
  id: string
  restaurant_id: string
  name: string
  position: number
  created_at: string
}

export type MenuItem = {
  id: string
  restaurant_id: string
  category_id: string | null
  name: string
  description: string
  price: number
  quantity?: number | null
  image_url: string
  food_type: 'veg' | 'non-veg'
  available: boolean
  created_at: string
}

export type Order = {
  id: string
  restaurant_id: string
  order_number: number
  customer_name: string
  items_text: string
  total_amount: number
  status: 'Pending' | 'Preparing' | 'Delivered'
  source: 'walkin' | 'qr' | 'waiter'
  table_number: number | null
  created_at: string
}
