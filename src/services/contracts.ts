export type ServiceResult<T> =
  | { data: T; error: null }
  | { data: null; error: string }

export type AuthUser = {
  id: string
  email: string
}

export type SignUpDetails = {
  restaurantName: string
  ownerName: string
  email: string
  mobile: string
  address: string
  password: string
}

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

export type RestaurantSettings = Pick<
  Restaurant,
  'name' | 'owner_name' | 'email' | 'mobile' | 'address' | 'gst_number' | 'opening_hours' | 'logo_url'
>

export type MenuCategory = {
  id: string
  restaurant_id: string
  name: string
  name_ta?: string
  position: number
  is_active?: boolean
  created_at: string
}

export type FoodType = 'veg' | 'non-veg' | 'egg'

export type PortionOption = {
  name: 'Small' | 'Regular' | 'Large'
  price: number
}

export type MenuModifier = {
  name: string
  price: number
}

export type MenuItem = {
  id: string
  restaurant_id: string
  category_id: string | null
  name: string
  name_ta?: string
  local_name?: string
  description: string
  price: number
  quantity?: number | null
  image_url: string
  food_type: FoodType
  available: boolean
  created_at: string
  preparation_time?: number
  kitchen_station?: string
  dine_in?: boolean
  takeaway?: boolean
  tax_percent?: number
  allergens?: string[]
  spice_level?: 'Mild' | 'Medium' | 'Hot' | 'Extra Hot'
  display_order?: number
  featured?: boolean
  best_seller?: boolean
  chef_special?: boolean
  todays_special?: boolean
  recommended?: boolean
  customer_favorite?: boolean
  seasonal?: boolean
  offer_label?: string
  portions?: PortionOption[]
  modifiers?: MenuModifier[]
}

export type MenuItemInput = {
  name: string
  localNameTamil?: string
  localName?: string
  description: string
  price: number
  quantity?: number
  imageUrl: string
  foodType: FoodType
  preparationTime?: number
  kitchenStation?: string
  dineIn?: boolean
  takeaway?: boolean
  taxPercent?: number
  allergens?: string[]
  spiceLevel?: MenuItem['spice_level']
  displayOrder?: number
  featured?: boolean
  bestSeller?: boolean
  chefSpecial?: boolean
  todaysSpecial?: boolean
  recommended?: boolean
  seasonal?: boolean
  offerLabel?: string
  portions?: PortionOption[]
  modifiers?: MenuModifier[]
}

export type MenuItemFormInput = MenuItemInput & {
  category: string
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

export type NewOrderInput = {
  customerName: string
  itemsText: string
  totalAmount: number
  status?: Order['status']
  tableNumber?: number | null
}

export type ImageBucket = 'menu-images' | 'restaurant-logos'

export interface AuthService {
  getSession(): Promise<ServiceResult<AuthUser | null>>
  onAuthStateChange(listener: (user: AuthUser | null) => void): () => void
  signIn(email: string, password: string): Promise<ServiceResult<null>>
  signUp(details: SignUpDetails): Promise<ServiceResult<AuthUser>>
  signOut(): Promise<ServiceResult<null>>
}

export interface RestaurantService {
  getForOwner(ownerId: string): Promise<ServiceResult<Restaurant | null>>
  create(details: SignUpDetails | { name: string; email: string }): Promise<ServiceResult<null>>
  updateSettings(id: string, settings: RestaurantSettings): Promise<ServiceResult<null>>
}

export interface MenuCategoryService {
  list(restaurantId: string): Promise<ServiceResult<MenuCategory[]>>
  ensure(restaurantId: string, name: string): Promise<ServiceResult<string>>
  create(restaurantId: string, name: string): Promise<ServiceResult<string>>
  update(id: string, restaurantId: string, name: string, position: number): Promise<ServiceResult<null>>
  delete(id: string, restaurantId: string): Promise<ServiceResult<null>>
  reorder(restaurantId: string, orderedIds: string[]): Promise<ServiceResult<null>>
}

export interface MenuItemService {
  list(restaurantId: string): Promise<ServiceResult<MenuItem[]>>
  create(restaurantId: string, categoryId: string, input: MenuItemInput): Promise<ServiceResult<null>>
  update(id: string, restaurantId: string, categoryId: string, input: MenuItemInput): Promise<ServiceResult<null>>
  setAvailable(id: string, restaurantId: string, available: boolean): Promise<ServiceResult<null>>
  delete(id: string, restaurantId: string): Promise<ServiceResult<null>>
  duplicate(id: string, restaurantId: string, categoryId: string): Promise<ServiceResult<null>>
  setAvailabilityMany(ids: string[], restaurantId: string, available: boolean): Promise<ServiceResult<null>>
}

export interface OrderService {
  list(restaurantId: string): Promise<ServiceResult<Order[]>>
  create(restaurantId: string, input: NewOrderInput): Promise<ServiceResult<null>>
  updateStatus(id: string, restaurantId: string, status: Order['status']): Promise<ServiceResult<null>>
  delete(id: string, restaurantId: string): Promise<ServiceResult<null>>
}

export interface ImageUploadService {
  upload(
    restaurantId: string,
    file: File,
    bucket: ImageBucket
  ): Promise<ServiceResult<string>>
}

export type AppServices = {
  auth: AuthService
  restaurants: RestaurantService
  menuCategories: MenuCategoryService
  menuItems: MenuItemService
  orders: OrderService
  images: ImageUploadService
}

export type MenuItemVariant = {
  id: string
  menu_item_id: string
  variant_name_ta: string
  variant_name_en: string
  price: number
  display_order: number
  is_available: boolean
  created_at: string
  updated_at: string
}

export type ModifierSelectionType = 'single' | 'multiple'

export type MenuModifierOption = {
  id: string
  modifier_group_id: string
  modifier_name_ta: string
  modifier_name_en: string
  additional_price: number
  is_available: boolean
  display_order: number
  created_at: string
  updated_at: string
}

export type ModifierGroup = {
  id: string
  restaurant_id: string
  group_name_ta: string
  group_name_en: string
  selection_type: ModifierSelectionType
  minimum_selections: number
  maximum_selections: number
  is_required: boolean
  display_order: number
  is_active: boolean
  created_at: string
  updated_at: string
  modifiers?: MenuModifierOption[]
}

export type ComboOfferItem = {
  id: string
  menuItemId: string
  quantity: number
  isOptional: boolean
}

export type ComboOffer = {
  id: string
  restaurant_id: string
  combo_name_ta: string
  combo_name_en: string
  description_ta: string
  description_en: string
  combo_image: string
  regular_total_price: number
  combo_price: number
  valid_from: string | null
  valid_until: string | null
  is_available: boolean
  display_order: number
  created_at: string
  updated_at: string
  items?: ComboOfferItem[]
}

export type VariantCreateInput = {
  menuItemId: string
  variantNameTa: string
  variantNameEn: string
  price: number
  displayOrder?: number
  isAvailable?: boolean
}

export type ModifierGroupInput = {
  groupNameTa: string
  groupNameEn: string
  selectionType: ModifierSelectionType
  minimumSelections: number
  maximumSelections: number
  isRequired?: boolean
  displayOrder?: number
  isActive?: boolean
}

export type ModifierInput = {
  modifierNameTa: string
  modifierNameEn: string
  additionalPrice: number
  isAvailable?: boolean
  displayOrder?: number
}

export type ComboCreateInput = {
  comboNameTa: string
  comboNameEn: string
  descriptionTa?: string
  descriptionEn?: string
  comboImage?: string
  comboPrice: number
  validFrom?: string | null
  validUntil?: string | null
  isAvailable?: boolean
  displayOrder?: number
  items: Array<{
    menuItemId: string
    quantity: number
    isOptional?: boolean
  }>
}

export type OrderItemSnapshotInput = {
  orderId: string
  menuItemId?: string | null
  comboOfferId?: string | null
  itemNameSnapshot: string
  variantSnapshot?: Record<string, unknown>
  modifiersSnapshot?: Array<Record<string, unknown>>
  comboSnapshot?: Array<Record<string, unknown>>
  quantity: number
  baseUnitPrice: number
  modifiersUnitPrice: number
  finalUnitPrice: number
  finalTotalPrice: number
}

export interface LocalMenuApiService {
  listLocalCategories(restaurantId: string): Promise<ServiceResult<Array<{
    id: string
    restaurant_id: string
    name_en: string
    name_ta: string
    position: number
    is_active: boolean
  }>>>
  createLocalCategory(restaurantId: string, input: {
    nameEn: string
    nameTa?: string
    position?: number
    isActive?: boolean
  }): Promise<ServiceResult<Record<string, unknown>>>
  updateLocalCategory(restaurantId: string, categoryId: string, input: Record<string, unknown>): Promise<ServiceResult<Record<string, unknown>>>
  deactivateLocalCategory(restaurantId: string, categoryId: string): Promise<ServiceResult<null>>
  listLocalItems(restaurantId: string, filters?: {
    search?: string
    categoryId?: string
    foodType?: 'veg' | 'non-veg' | 'egg'
    sort?: 'name' | 'price-low' | 'price-high' | 'newest'
  }): Promise<ServiceResult<Array<Record<string, unknown>>>>
  createLocalItem(restaurantId: string, input: Record<string, unknown>): Promise<ServiceResult<Record<string, unknown>>>
  updateLocalItem(restaurantId: string, itemId: string, input: Record<string, unknown>): Promise<ServiceResult<Record<string, unknown>>>
  deactivateLocalItem(restaurantId: string, itemId: string): Promise<ServiceResult<Record<string, unknown>>>
  listVariants(restaurantId: string, menuItemId: string): Promise<ServiceResult<MenuItemVariant[]>>
  createVariant(restaurantId: string, input: VariantCreateInput): Promise<ServiceResult<MenuItemVariant>>
  updateVariant(restaurantId: string, variantId: string, input: Partial<Omit<VariantCreateInput, 'menuItemId'>>): Promise<ServiceResult<MenuItemVariant>>
  deactivateVariant(restaurantId: string, variantId: string): Promise<ServiceResult<MenuItemVariant>>
  listModifierGroups(restaurantId: string): Promise<ServiceResult<ModifierGroup[]>>
  createModifierGroup(restaurantId: string, input: ModifierGroupInput): Promise<ServiceResult<ModifierGroup>>
  updateModifierGroup(restaurantId: string, groupId: string, input: Partial<ModifierGroupInput>): Promise<ServiceResult<ModifierGroup>>
  createModifier(restaurantId: string, groupId: string, input: ModifierInput): Promise<ServiceResult<MenuModifierOption>>
  updateModifier(restaurantId: string, modifierId: string, input: Partial<ModifierInput>): Promise<ServiceResult<MenuModifierOption>>
  removeModifier(restaurantId: string, modifierId: string): Promise<ServiceResult<null>>
  assignModifierGroup(restaurantId: string, menuItemId: string, groupId: string): Promise<ServiceResult<null>>
  removeModifierAssignment(restaurantId: string, menuItemId: string, groupId: string): Promise<ServiceResult<null>>
  listCombos(restaurantId: string): Promise<ServiceResult<ComboOffer[]>>
  createCombo(restaurantId: string, input: ComboCreateInput): Promise<ServiceResult<ComboOffer>>
  updateCombo(restaurantId: string, comboId: string, input: Partial<Omit<ComboCreateInput, 'items'>>): Promise<ServiceResult<ComboOffer>>
  addComboItem(restaurantId: string, comboId: string, input: { menuItemId: string; quantity?: number; isOptional?: boolean }): Promise<ServiceResult<null>>
  removeComboItem(restaurantId: string, comboId: string, menuItemId: string): Promise<ServiceResult<null>>
  calculateCombo(restaurantId: string, comboId: string): Promise<ServiceResult<{
    comboPrice: number
    regularTotal: number
    storedRegularTotal: number
    available: boolean
    unavailableItems: string[]
  }>>
  createOrderItemSnapshot(restaurantId: string, input: OrderItemSnapshotInput): Promise<ServiceResult<unknown>>
}
