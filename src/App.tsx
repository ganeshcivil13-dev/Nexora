import { useEffect, useMemo, useState } from 'react'
import './index.css'
import { AuthProvider, useAuth } from './lib/auth'
import type { MenuItem, MenuCategory, Order, Restaurant } from './services/contracts'
import { services } from './services'
import { useMenu } from './lib/menu'
import { useOrders } from './lib/orders'
import { useImageUpload } from './lib/imageUpload'
import { calculateItemPrice } from './lib/menuUtils'
import type { MenuModifier, PortionOption } from './services/contracts'
import AuthScreen from './components/AuthScreen'
import WaiterLoginScreen from './components/WaiterLoginScreen'
import WaiterScreen from './components/WaiterScreen'
import KitchenLoginScreen from './components/KitchenLoginScreen'
import KitchenScreen from './components/KitchenScreen'
import { LocalStaffAuthProvider, useLocalStaffAuth } from './lib/localStaffAuth'

export default function App() {
  const path = window.location.pathname.replace(/\/+$/, '')
  if (path === '/waiter') {
    return (
      <LocalStaffAuthProvider allowedRole="waiter">
        <WaiterAppShell />
      </LocalStaffAuthProvider>
    )
  }
  if (path === '/kitchen') {
    return (
      <LocalStaffAuthProvider allowedRole="kitchen">
        <KitchenAppShell />
      </LocalStaffAuthProvider>
    )
  }

  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  )
}

function WaiterAppShell() {
  const { session, loading } = useLocalStaffAuth()

  if (loading) {
    return <div className="auth-screen"><p className="muted">Checking staff session…</p></div>
  }
  if (!session) return <WaiterLoginScreen />
  if (session.role !== 'waiter') {
    return <div className="auth-screen"><p className="error-text">Waiter access is required.</p></div>
  }
  return <WaiterScreen />
}

function KitchenAppShell() {
  const { session, loading } = useLocalStaffAuth()

  if (loading) {
    return <div className="auth-screen"><p className="muted">Checking staff session…</p></div>
  }
  if (!session) return <KitchenLoginScreen />
  if (session.role !== 'kitchen') {
    return <div className="auth-screen"><p className="error-text">Kitchen access is required.</p></div>
  }
  return <KitchenScreen />
}

function AppShell() {
  const { user, restaurant, loading, signOut } = useAuth()

  if (loading) {
    return (
      <div className="auth-screen">
        <p className="muted">Loading…</p>
      </div>
    )
  }

  // Protected: only authenticated owners with a restaurant reach the dashboard
  if (!user || !restaurant) {
    return <AuthScreen />
  }

  return <Dashboard restaurant={restaurant} onSignOut={signOut} />
}

const DEFAULT_CATEGORIES = [
  "Breakfast / காலை உணவு",
  "Idli & Dosa / இட்லி மற்றும் தோசை",
  "Poori & Chapati / பூரி மற்றும் சப்பாத்தி",
  "Rice Varieties / சாத வகைகள்",
  "Biryani / பிரியாணி",
  "Meals / சாப்பாடு",
  "South Indian Tiffin / சிற்றுண்டி",
  "Snacks / தின்பண்டங்கள்",
  "Starters / தொடக்க உணவுகள்",
  "Non-Veg Specials / அசைவ சிறப்பு உணவுகள்",
  "Beverages / பானங்கள்",
  "Fresh Juices / பழச்சாறுகள்",
  "Desserts / இனிப்புகள்",
]

function Dashboard({ restaurant: initialRestaurant, onSignOut }: { restaurant: Restaurant; onSignOut: () => Promise<{ error: string | null }> }) {
  const { refreshRestaurant } = useAuth()
  const restaurantId = initialRestaurant.id

  const {
    fetchMenu,
    createCategory,
    updateCategory,
    deleteCategory,
    reorderCategories,
    addMenuItem,
    updateMenuItem,
    toggleMenuItem,
    deleteMenuItem,
    duplicateMenuItem,
    setAvailabilityMany,
  } = useMenu(restaurantId)
  const { fetchOrders, addOrder, updateOrderStatus, deleteOrder } = useOrders(restaurantId)
  const { upload, uploading } = useImageUpload(restaurantId)

  const [restaurant] = useState<Restaurant>(initialRestaurant)
  const [page, setPage] = useState("Dashboard")
  const [message, setMessage] = useState("")

  const [foods, setFoods] = useState<MenuItem[]>([])
  const [categories, setCategories] = useState<MenuCategory[]>([])
  const [menuLoading, setMenuLoading] = useState(true)

  const [orders, setOrders] = useState<Order[]>([])
  const [ordersLoading, setOrdersLoading] = useState(true)

  const [foodName, setFoodName] = useState("")
  const [foodCategory, setFoodCategory] = useState(DEFAULT_CATEGORIES[0])
  const [foodDescription, setFoodDescription] = useState("")
  const [foodPrice, setFoodPrice] = useState("")
  const [foodQuantity, setFoodQuantity] = useState("")
  const [foodImage, setFoodImage] = useState("")
  const [foodType, setFoodType] = useState<"veg" | "non-veg" | "egg">("veg")
  const [foodLocalName, setFoodLocalName] = useState("")
  const [preparationTime, setPreparationTime] = useState("")
  const [kitchenStation, setKitchenStation] = useState("")
  const [taxPercent, setTaxPercent] = useState("")
  const [allergens, setAllergens] = useState("")
  const [dineIn, setDineIn] = useState(true)
  const [takeaway, setTakeaway] = useState(true)
  const [featured, setFeatured] = useState(false)
  const [todaysSpecial, setTodaysSpecial] = useState(false)
  const [chefSpecial, setChefSpecial] = useState(false)
  const [recommended, setRecommended] = useState(false)
  const [offerLabel, setOfferLabel] = useState("")
  const [portionPrices, setPortionPrices] = useState({ Small: "", Regular: "", Large: "" })
  const [modifierName, setModifierName] = useState("")
  const [modifierPrice, setModifierPrice] = useState("")
  const [modifiers, setModifiers] = useState<MenuModifier[]>([])
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saveBusy, setSaveBusy] = useState(false)

  // Food Menu search + filter
  const [search, setSearch] = useState("")
  const [categoryFilter, setCategoryFilter] = useState("All")
  const [foodTypeFilter, setFoodTypeFilter] = useState<"All" | "veg" | "non-veg" | "egg">("All")
  const [sortMode, setSortMode] = useState<"name" | "price-low" | "price-high" | "newest">("name")
  const [previewCategory, setPreviewCategory] = useState("All")
  const [previewPortions, setPreviewPortions] = useState<Record<string, PortionOption['name']>>({})
  const [previewModifiers, setPreviewModifiers] = useState<Record<string, string[]>>({})
  const [previewQuantities, setPreviewQuantities] = useState<Record<string, number>>({})
  const [previewSubmitting, setPreviewSubmitting] = useState<Record<string, boolean>>({})

  // Settings form
  const [settings, setSettings] = useState({
    name: restaurant.name,
    owner_name: restaurant.owner_name,
    email: restaurant.email,
    mobile: restaurant.mobile,
    address: restaurant.address,
    gst_number: restaurant.gst_number,
    opening_hours: restaurant.opening_hours,
    logo_url: restaurant.logo_url,
  })
  const { upload: uploadLogo, uploading: logoUploading } = useImageUpload(restaurantId, 'restaurant-logos')
  const [saveSettingsBusy, setSaveSettingsBusy] = useState(false)

  async function loadAll() {
    const [menuResult, ordersResult] = await Promise.all([fetchMenu(), fetchOrders()])
    if (menuResult.error) setMessage(`Could not load menu: ${menuResult.error}`)
    else {
      setFoods(menuResult.items)
      setCategories(menuResult.categories)
    }
    if (ordersResult.error) setMessage((m) => (m ? m : `Could not load orders: ${ordersResult.error}`))
    else setOrders(ordersResult.orders)
    setMenuLoading(false)
    setOrdersLoading(false)
  }

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      if (cancelled) return
      await loadAll()
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurantId])

  async function handleLogoUpload(file: File) {
    const result = await uploadLogo(file)
    if (result.error !== null) {
      setMessage(`Logo upload failed: ${result.error}`)
      return
    }
    setSettings((s) => ({ ...s, logo_url: result.url }))
  }

  async function saveSettings() {
    setSaveSettingsBusy(true)
    const result = await services.restaurants.updateSettings(restaurantId, {
      name: settings.name.trim() || restaurant.name,
      owner_name: settings.owner_name,
      email: settings.email,
      mobile: settings.mobile,
      address: settings.address,
      gst_number: settings.gst_number,
      opening_hours: settings.opening_hours,
      logo_url: settings.logo_url,
    })
    setSaveSettingsBusy(false)
    if (result.error) {
      setMessage(`Could not save settings: ${result.error}`)
      return
    }
    const refreshed = await refreshRestaurant()
    if (refreshed.error !== null) {
      setMessage(`Settings saved, but restaurant details could not be refreshed: ${refreshed.error}`)
      return
    }
    setMessage('Settings saved.')
  }

  async function handleSignOut() {
    const result = await onSignOut()
    if (result.error) setMessage(`Could not sign out: ${result.error}`)
  }

  function resetFoodForm() {
    setFoodName("")
    setFoodLocalName("")
    setFoodCategory(DEFAULT_CATEGORIES[0])
    setFoodDescription("")
    setFoodPrice("")
    setFoodQuantity("")
    setFoodImage("")
    setFoodType("veg")
    setPreparationTime("")
    setKitchenStation("")
    setTaxPercent("")
    setAllergens("")
    setDineIn(true)
    setTakeaway(true)
    setFeatured(false)
    setTodaysSpecial(false)
    setChefSpecial(false)
    setRecommended(false)
    setOfferLabel("")
    setPortionPrices({ Small: "", Regular: "", Large: "" })
    setModifiers([])
    setModifierName("")
    setModifierPrice("")
    setEditingId(null)
  }

  async function saveFood() {
    const parsedPrice = Number(foodPrice)
    if (!foodName.trim() || foodPrice === "" || !Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      setMessage("Food name and valid price are required.")
      return
    }
    if (foodQuantity !== "" && (!Number.isFinite(Number(foodQuantity)) || Number(foodQuantity) < 0)) {
      setMessage("Food quantity cannot be negative.")
      return
    }
    if (taxPercent !== "" && (!Number.isFinite(Number(taxPercent)) || Number(taxPercent) < 0 || Number(taxPercent) > 100)) {
      setMessage("Tax percentage must be between 0 and 100.")
      return
    }
    if (preparationTime !== "" && (!Number.isInteger(Number(preparationTime)) || Number(preparationTime) < 0)) {
      setMessage("Preparation time must be a whole number of minutes.")
      return
    }
    if ((["Small", "Regular", "Large"] as const).some((portion) =>
      portionPrices[portion] !== "" &&
      (!Number.isFinite(Number(portionPrices[portion])) || Number(portionPrices[portion]) <= 0)
    )) {
      setMessage("Portion prices must be greater than zero.")
      return
    }
    setSaveBusy(true)
    const portions: PortionOption[] = (["Small", "Regular", "Large"] as const)
      .flatMap((name) => {
        const value = portionPrices[name]
        return value !== "" && Number(value) > 0 ? [{ name, price: Number(value) }] : []
      })
    const input = {
      name: foodName.trim(),
      localNameTamil: foodLocalName.trim() || undefined,
      localName: foodLocalName.trim() || undefined,
      category: foodCategory,
      description: foodDescription.trim(),
      price: Number(foodPrice),
      ...(foodQuantity !== "" ? { quantity: Number(foodQuantity) } : {}),
      imageUrl: foodImage,
      foodType,
      preparationTime: preparationTime !== "" ? Number(preparationTime) : undefined,
      kitchenStation: kitchenStation.trim() || undefined,
      dineIn,
      takeaway,
      taxPercent: taxPercent !== "" ? Number(taxPercent) : undefined,
      allergens: allergens.split(",").map((value) => value.trim()).filter(Boolean),
      featured,
      chefSpecial,
      todaysSpecial,
      recommended,
      offerLabel: offerLabel.trim() || undefined,
      portions,
      modifiers,
    }
    const result = editingId !== null
      ? await updateMenuItem(editingId, input)
      : await addMenuItem(input)
    setSaveBusy(false)

    if (result.error) {
      setMessage(`Save failed: ${result.error}`)
      return
    }
    const refreshed = await fetchMenu()
    if (!refreshed.error) {
      setFoods(refreshed.items)
      setCategories(refreshed.categories)
    }
    setMessage(editingId !== null ? "Food updated successfully." : "Food added successfully.")
    resetFoodForm()
  }

  function editFood(food: MenuItem) {
    setFoodName(food.name)
    setFoodLocalName(food.local_name ?? "")
    setFoodCategory(categories.find((c) => c.id === food.category_id)?.name ?? DEFAULT_CATEGORIES[0])
    setFoodDescription(food.description)
    setFoodPrice(String(food.price))
    setFoodQuantity(food.quantity != null ? String(food.quantity) : "")
    setFoodImage(food.image_url)
    setFoodType(food.food_type)
    setPreparationTime(food.preparation_time != null ? String(food.preparation_time) : "")
    setKitchenStation(food.kitchen_station ?? "")
    setTaxPercent(food.tax_percent != null ? String(food.tax_percent) : "")
    setAllergens((food.allergens ?? []).join(", "))
    setDineIn(food.dine_in !== false)
    setTakeaway(food.takeaway !== false)
    setFeatured(food.featured === true)
    setTodaysSpecial(food.todays_special === true)
    setChefSpecial(food.chef_special === true)
    setRecommended(food.recommended === true)
    setOfferLabel(food.offer_label ?? "")
    setPortionPrices({
      Small: food.portions?.find((portion) => portion.name === 'Small')?.price.toString() ?? "",
      Regular: food.portions?.find((portion) => portion.name === 'Regular')?.price.toString() ?? "",
      Large: food.portions?.find((portion) => portion.name === 'Large')?.price.toString() ?? "",
    })
    setModifiers(food.modifiers ?? [])
    setEditingId(food.id)
    setPage("Food Menu")
    setMessage("")
  }

  async function deleteFood(id: string) {
    if (confirm("Delete this food item? Items with historical orders will be safely sold out instead.")) {
      const result = await deleteMenuItem(id)
      if (result.error) {
        setMessage(`Delete failed: ${result.error}`)
        return
      }
      setFoods((old) => old.filter((food) => food.id !== id))
      setMessage("Food deleted or sold out safely. Historical orders were preserved.")
    }
  }

  async function toggleFood(id: string) {
    const food = foods.find((f) => f.id === id)
    if (!food) return
    const result = await toggleMenuItem(id, !food.available)
    if (result.error) {
      setMessage(`Update failed: ${result.error}`)
      return
    }
    setFoods((old) => old.map((f) => (f.id === id ? { ...f, available: !f.available } : f)))
  }

  async function duplicateFood(food: MenuItem) {
    const categoryId = food.category_id
    if (!categoryId) {
      setMessage("This item needs a category before it can be duplicated.")
      return
    }
    const result = await duplicateMenuItem(food.id, categoryId)
    if (result.error) {
      setMessage(`Duplicate failed: ${result.error}`)
      return
    }
    const refreshed = await fetchMenu()
    if (!refreshed.error) setFoods(refreshed.items)
    setMessage("Food item duplicated as unavailable. Review and publish it.")
  }

  async function setFilteredAvailability(available: boolean) {
    if (filteredFoods.length === 0) {
      setMessage("No matching food items to update.")
      return
    }
    const result = await setAvailabilityMany(filteredFoods.map((food) => food.id), available)
    if (result.error) {
      setMessage(`Bulk update failed: ${result.error}`)
      return
    }
    const ids = new Set(filteredFoods.map((food) => food.id))
    setFoods((old) => old.map((food) => ids.has(food.id) ? { ...food, available } : food))
    setMessage(`${ids.size} food item(s) marked ${available ? "available" : "sold out"}.`)
  }

  async function addCategoryFromPrompt() {
    const name = prompt("Enter category name")
    if (!name?.trim()) return
    const result = await createCategory(name)
    if (result.error) {
      setMessage(`Could not add category: ${result.error}`)
      return
    }
    const refreshed = await fetchMenu()
    if (!refreshed.error) setCategories(refreshed.categories)
    setMessage("Category added.")
  }

  async function renameCategory(category: MenuCategory) {
    const name = prompt("Rename category", category.name)
    if (!name?.trim() || name.trim() === category.name) return
    const result = await updateCategory(category.id, name, category.position)
    if (result.error) {
      setMessage(`Could not rename category: ${result.error}`)
      return
    }
    setCategories((old) => old.map((item) => item.id === category.id ? { ...item, name: name.trim() } : item))
    setMessage("Category renamed.")
  }

  async function deleteCategorySafe(category: MenuCategory) {
    if (!confirm(`Delete "${category.name}"? Items in this category will be kept and marked uncategorised.`)) return
    const result = await deleteCategory(category.id)
    if (result.error) {
      setMessage(`Could not delete category: ${result.error}`)
      return
    }
    setCategories((old) => old.filter((item) => item.id !== category.id))
    setFoods((old) => old.map((food) => food.category_id === category.id ? { ...food, category_id: null } : food))
    setMessage("Category deleted. Existing items were kept.")
  }

  async function moveCategory(category: MenuCategory, direction: -1 | 1) {
    const ordered = [...categories].sort((a, b) => a.position - b.position)
    const index = ordered.findIndex((item) => item.id === category.id)
    const nextIndex = index + direction
    if (index < 0 || nextIndex < 0 || nextIndex >= ordered.length) return
    ;[ordered[index], ordered[nextIndex]] = [ordered[nextIndex], ordered[index]]
    const result = await reorderCategories(ordered.map((item) => item.id))
    if (result.error) {
      setMessage(`Could not reorder categories: ${result.error}`)
      return
    }
    setCategories(ordered.map((item, position) => ({ ...item, position })))
  }

  async function addPreviewToOrder(food: MenuItem) {
    if (!food.available) {
      setMessage("This item is sold out.")
      return
    }
    if (previewSubmitting[food.id]) return
    setPreviewSubmitting((old) => ({ ...old, [food.id]: true }))
    const portion = previewPortions[food.id] ?? 'Regular'
    const quantity = Math.max(1, previewQuantities[food.id] ?? 1)
    const selectedModifiers = (previewModifiers[food.id] ?? [])
      .map((name) => food.modifiers?.find((modifier) => modifier.name === name))
      .filter((modifier): modifier is MenuModifier => Boolean(modifier))
    const total = calculateItemPrice(food, portion, selectedModifiers, quantity)
    const modifierText = selectedModifiers.length > 0
      ? ` + ${selectedModifiers.map((modifier) => modifier.name).join(", ")}`
      : ""
    const result = await addOrder({
      customerName: "Walk-in Customer",
      itemsText: `${food.name} (${portion}) x ${quantity}${modifierText}`,
      totalAmount: total,
    })
    setPreviewSubmitting((old) => ({ ...old, [food.id]: false }))
    if (result.error) {
      setMessage(`Could not add menu item: ${result.error}`)
      return
    }
    const refreshed = await fetchOrders()
    if (!refreshed.error) setOrders(refreshed.orders)
    setMessage(`${food.name} added to the order.`)
  }

  async function changeOrderStatus(id: string, status: Order["status"]) {
    const result = await updateOrderStatus(id, status)
    if (result.error) {
      setMessage(`Could not update order: ${result.error}`)
      return
    }
    setOrders((old) => old.map((o) => (o.id === id ? { ...o, status } : o)))
  }

  async function removeOrder(id: string) {
    if (!confirm("Delete this order?")) return
    const result = await deleteOrder(id)
    if (result.error) {
      setMessage(`Could not delete order: ${result.error}`)
      return
    }
    setOrders((old) => old.filter((o) => o.id !== id))
  }

  async function createDemoOrder() {
    const firstFood = foods[0]
    const result = await addOrder({
      customerName: "Walk-in Customer",
      itemsText: firstFood ? `${firstFood.name} x 1` : "Sample item x 1",
      totalAmount: firstFood ? Number(firstFood.price) : 100,
    })
    if (result.error) {
      setMessage(`Could not create order: ${result.error}`)
      return
    }
    const refreshed = await fetchOrders()
    if (!refreshed.error) setOrders(refreshed.orders)
    setMessage("Order created.")
  }

  // Real figures from the database
  const totalSales = useMemo(
    () => orders.filter((o) => o.status === "Delivered").reduce((sum, o) => sum + Number(o.total_amount), 0),
    [orders]
  )
  const pendingOrders = orders.filter((o) => o.status === "Pending").length

  const filteredFoods = useMemo(() => {
    const q = search.trim().toLowerCase()
    const filtered = foods.filter((food) => {
      const matchesSearch = !q
        || food.name.toLowerCase().includes(q)
        || (food.local_name ?? '').toLowerCase().includes(q)
        || (food.name_ta ?? '').toLowerCase().includes(q)
        || food.description.toLowerCase().includes(q)
      const categoryName = categories.find((c) => c.id === food.category_id)?.name ?? "Uncategorised"
      const matchesCategory = categoryFilter === "All" || categoryName === categoryFilter
      const matchesType = foodTypeFilter === "All" || food.food_type === foodTypeFilter
      return matchesSearch && matchesCategory && matchesType
    })
    return [...filtered].sort((a, b) => {
      if (sortMode === "price-low") return Number(a.price) - Number(b.price)
      if (sortMode === "price-high") return Number(b.price) - Number(a.price)
      if (sortMode === "newest") return b.created_at.localeCompare(a.created_at)
      return a.name.localeCompare(b.name)
    })
  }, [foods, categories, search, categoryFilter, foodTypeFilter, sortMode])

  const menuItems = ["Dashboard", "Food Menu", "Orders", "Kitchen", "Stock", "Reports", "QR Menu", "Settings"]
  const allCategoryNames = Array.from(new Set([...categories.map((c) => c.name), ...DEFAULT_CATEGORIES]))

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          {restaurant.logo_url
            ? <img className="brand-logo" src={restaurant.logo_url} alt="Logo" />
            : <div className="brand-icon">N</div>}
          <div>
            <h2>NEXORA</h2>
            <small>SMART MENU</small>
          </div>
        </div>

        <div className="side-label">MAIN MENU</div>
        {menuItems.map((item) => (
          <button
            key={item}
            className={`nav-item ${page === item ? "active" : ""}`}
            onClick={() => { setPage(item); setMessage(""); }}
          >
            <span>{{
              Dashboard: "▦", "Food Menu": "☷", Orders: "▤", Kitchen: "♨",
              Stock: "□", Reports: "▥", "QR Menu": "▦", Settings: "⚙"
            }[item]}</span>
            {item}
          </button>
        ))}

        <div className="sidebar-bottom">
          <div className="online-dot"></div>
          <span>{restaurant.name}</span>
          <button className="text-btn signout-btn" onClick={() => { void handleSignOut() }}>Sign Out</button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h2>{page}</h2>
            <p>Welcome to your restaurant management system</p>
          </div>
          <div className="top-right">
            <span className="status-pill">● Online</span>
            {restaurant.logo_url
              ? <img className="avatar avatar-img" src={restaurant.logo_url} alt="Owner" />
              : <div className="avatar">{(settings.owner_name || restaurant.owner_name || "O").charAt(0).toUpperCase()}</div>}
          </div>
        </header>

        <div className="content">
          {message && <div className="message">{message}</div>}

          {page === "Dashboard" && (
            <>
              <div className="welcome">
                <div>
                  <h1>Welcome to {restaurant.name} 👋</h1>
                  <p>Manage your restaurant from one simple dashboard.</p>
                </div>
                <button className="primary-btn" onClick={() => setPage("Food Menu")}>+ Add Food</button>
              </div>

              <div className="stats-grid">
                <Stat title="Total Food Items" value={foods.length} icon="🍽️" />
                <Stat title="Total Orders" value={orders.length} icon="🧾" />
                <Stat title="Pending Orders" value={pendingOrders} icon="⏳" />
                <Stat title="Delivered Sales" value={`₹${totalSales}`} icon="💰" />
              </div>

              <section className="panel">
                <div className="panel-heading">
                  <h3>Recent Orders</h3>
                  <button className="text-btn" onClick={() => setPage("Orders")}>View All →</button>
                </div>
                {ordersLoading ? <p className="muted">Loading orders…</p> : (
                  <OrderTable orders={orders.slice(0, 5)} updateOrder={changeOrderStatus} />
                )}
              </section>

              <section className="panel">
                <h3>Quick Actions</h3>
                <div className="quick-grid">
                  <button onClick={() => setPage("Food Menu")}>🍛<span>Add Food Item</span></button>
                  <button onClick={() => setPage("Orders")}>🧾<span>Manage Orders</span></button>
                  <button onClick={() => setPage("Stock")}>📦<span>Check Stock</span></button>
                  <button onClick={() => setPage("QR Menu")}>📱<span>View QR Menu</span></button>
                </div>
              </section>
            </>
          )}

          {page === "Food Menu" && (
            <>
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h3>{editingId ? "Edit Food Item" : "Add New Food Item"}</h3>
                    <p className="muted">Create and manage your restaurant menu.</p>
                  </div>
                </div>

                <div className="form-grid">
                  <label>Food Name
                    <input value={foodName} onChange={(e) => setFoodName(e.target.value)} placeholder="Enter food name" />
                  </label>
                  <label>Local Language Name
                    <input value={foodLocalName} onChange={(e) => setFoodLocalName(e.target.value)} placeholder="Optional local name" />
                  </label>
                  <label>Category
                    <select value={foodCategory} onChange={(e) => setFoodCategory(e.target.value)}>
                      {allCategoryNames.map((name) => <option key={name}>{name}</option>)}
                    </select>
                  </label>
                  <label>Description
                    <input value={foodDescription} onChange={(e) => setFoodDescription(e.target.value)} placeholder="Short description shown to customers" />
                  </label>
                  <label>Price (₹)
                    <input type="number" min="1" value={foodPrice} onChange={(e) => setFoodPrice(e.target.value)} placeholder="Enter price" />
                  </label>
                  <label>Food Quantity
                    <input type="number" min="0" value={foodQuantity} onChange={(e) => setFoodQuantity(e.target.value)} placeholder="Enter quantity" />
                  </label>
                  <label>Food Type
                    <select value={foodType} onChange={(e) => setFoodType(e.target.value as "veg" | "non-veg" | "egg")}>
                      <option value="veg">🌿 Veg</option>
                      <option value="non-veg">🍗 Non-Veg</option>
                      <option value="egg">🥚 Egg</option>
                    </select>
                  </label>
                  <label>Preparation Time (minutes)
                    <input type="number" min="0" value={preparationTime} onChange={(e) => setPreparationTime(e.target.value)} placeholder="For example, 15" />
                  </label>
                  <label>Kitchen Station
                    <input value={kitchenStation} onChange={(e) => setKitchenStation(e.target.value)} placeholder="For example, Grill or Tandoor" />
                  </label>
                  <label>Tax (%)
                    <input type="number" min="0" max="100" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} placeholder="0" />
                  </label>
                  <label>Allergens
                    <input value={allergens} onChange={(e) => setAllergens(e.target.value)} placeholder="Nuts, dairy, gluten" />
                  </label>
                  <label>Food Image {uploading && <small className="muted">(Uploading…)</small>}
                    <input type="file" accept="image/*" onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const result = await upload(file);
                      if (result.error) {
                        setMessage(`Image upload failed: ${result.error}`);
                        return;
                      }
                      setFoodImage(result.url);
                    }} />
                  </label>
                </div>

                <div className="premium-menu-options">
                  <div className="option-group">
                    <h4>Portion Prices</h4>
                    <div className="portion-grid">
                      {(["Small", "Regular", "Large"] as const).map((portion) => (
                        <label key={portion}>{portion}
                          <input
                            type="number"
                            min="1"
                            value={portionPrices[portion]}
                            onChange={(e) => setPortionPrices((old) => ({ ...old, [portion]: e.target.value }))}
                            placeholder="Optional"
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="option-group">
                    <h4>Add-ons and Modifiers</h4>
                    <div className="modifier-builder">
                      <input value={modifierName} onChange={(e) => setModifierName(e.target.value)} placeholder="Modifier name" />
                      <input type="number" min="0" value={modifierPrice} onChange={(e) => setModifierPrice(e.target.value)} placeholder="Extra price" />
                      <button
                        className="secondary-btn"
                        type="button"
                        onClick={() => {
                          if (!modifierName.trim() || modifierPrice === "" || Number(modifierPrice) < 0) return
                          setModifiers((old) => [...old, { name: modifierName.trim(), price: Number(modifierPrice) }])
                          setModifierName("")
                          setModifierPrice("")
                        }}
                      >
                        Add
                      </button>
                    </div>
                    {modifiers.map((modifier, index) => (
                      <div className="modifier-row" key={`${modifier.name}-${index}`}>
                        <span>{modifier.name}</span>
                        <strong>+₹{modifier.price}</strong>
                        <button type="button" onClick={() => setModifiers((old) => old.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
                      </div>
                    ))}
                  </div>
                  <div className="option-group premium-checks">
                    <h4>Availability and Promotions</h4>
                    <label><input type="checkbox" checked={dineIn} onChange={(e) => setDineIn(e.target.checked)} /> Dine-in</label>
                    <label><input type="checkbox" checked={takeaway} onChange={(e) => setTakeaway(e.target.checked)} /> Takeaway</label>
                    <label><input type="checkbox" checked={featured} onChange={(e) => setFeatured(e.target.checked)} /> Featured</label>
                    <label><input type="checkbox" checked={todaysSpecial} onChange={(e) => setTodaysSpecial(e.target.checked)} /> Today's Special</label>
                    <label><input type="checkbox" checked={chefSpecial} onChange={(e) => setChefSpecial(e.target.checked)} /> Chef's Special</label>
                    <label><input type="checkbox" checked={recommended} onChange={(e) => setRecommended(e.target.checked)} /> Recommended</label>
                    <label>Offer label
                      <input value={offerLabel} onChange={(e) => setOfferLabel(e.target.value)} placeholder="For example, 20% off" />
                    </label>
                  </div>
                </div>

                {foodImage && <img className="upload-preview" src={foodImage} alt="Food preview" />}

                <div className="form-actions">
                  <button className="primary-btn" onClick={saveFood} disabled={saveBusy || uploading}>
                    {saveBusy ? "Saving…" : editingId ? "Update Food" : "Add Food"}
                  </button>
                  <button className="secondary-btn" onClick={resetFoodForm}>Clear</button>
                </div>
              </section>

              <section className="panel category-manager">
                <div className="panel-heading">
                  <div>
                    <h3>Category Management</h3>
                    <p className="muted">Add, rename, reorder or safely delete menu categories.</p>
                  </div>
                  <button className="secondary-btn" onClick={addCategoryFromPrompt}>+ Add Category</button>
                </div>
                <div className="category-manager-list">
                  {categories.map((category) => (
                    <div className="category-manager-row" key={category.id}>
                      <strong>{category.name}</strong>
                      <div>
                        <button onClick={() => moveCategory(category, -1)} aria-label={`Move ${category.name} up`}>↑</button>
                        <button onClick={() => moveCategory(category, 1)} aria-label={`Move ${category.name} down`}>↓</button>
                        <button onClick={() => renameCategory(category)}>Rename</button>
                        <button className="danger-btn" onClick={() => deleteCategorySafe(category)}>Delete</button>
                      </div>
                    </div>
                  ))}
                  {categories.length === 0 && <p className="muted">No custom categories yet.</p>}
                </div>
              </section>

              <section className="panel">
                <div className="panel-heading food-menu-toolbar">
                  <h3>Food Items ({foods.length})</h3>
                  <div className="filter-row">
                    <input
                      className="search-input"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search food…"
                    />
                    <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                      <option value="All">All Categories</option>
                      {allCategoryNames.map((name) => <option key={name}>{name}</option>)}
                    </select>
                    <select value={foodTypeFilter} onChange={(e) => setFoodTypeFilter(e.target.value as "All" | "veg" | "non-veg" | "egg")}>
                      <option value="All">All Food Types</option>
                      <option value="veg">Veg</option>
                      <option value="non-veg">Non-Veg</option>
                      <option value="egg">Egg</option>
                    </select>
                    <select value={sortMode} onChange={(e) => setSortMode(e.target.value as "name" | "price-low" | "price-high" | "newest")}>
                      <option value="name">Name</option>
                      <option value="price-low">Price: Low to High</option>
                      <option value="price-high">Price: High to Low</option>
                      <option value="newest">Newest</option>
                    </select>
                    <button className="secondary-btn" onClick={() => void setFilteredAvailability(true)}>Bulk Available</button>
                    <button className="secondary-btn" onClick={() => void setFilteredAvailability(false)}>Bulk Sold Out</button>
                  </div>
                </div>
                {menuLoading ? (
                  <p className="muted">Loading menu…</p>
                ) : filteredFoods.length === 0 ? (
                  <p className="muted">{foods.length === 0 ? "No food items yet. Add your first item above." : "No items match your search or filter."}</p>
                ) : (
                  <div className="food-grid">
                    {filteredFoods.map((food) => (
                      <div className="food-card" key={food.id}>
                        {food.image_url
                          ? <img src={food.image_url} alt={food.name} />
                          : <div className="food-placeholder">🍽️</div>}
                        <div className="food-info">
                          <div className="food-tags">
                            <span className="category-tag">{categories.find((c) => c.id === food.category_id)?.name ?? "Uncategorised"}</span>
                            <span className={`food-type-tag ${food.food_type}`}>
                              {food.food_type === "veg" ? "● Veg" : food.food_type === "egg" ? "● Egg" : "● Non-Veg"}
                            </span>
                          </div>
                          {(food.best_seller || food.chef_special || food.todays_special || food.offer_label) && (
                            <div className="premium-badges">
                              {food.best_seller && <span>Best Seller</span>}
                              {food.chef_special && <span>Chef's Special</span>}
                              {food.todays_special && <span>Today's Special</span>}
                              {food.offer_label && <span>{food.offer_label}</span>}
                            </div>
                          )}
                          <h4>{food.name}</h4>
                          {(food.name_ta || food.local_name) && <small className="local-name">{food.name_ta || food.local_name}</small>}
                          {food.description && <p className="muted food-desc">{food.description}</p>}
                          <strong>₹{food.price}</strong>
                          {food.quantity != null && <p className="muted">Qty: {food.quantity}</p>}
                          {food.preparation_time != null && <p className="muted">{food.preparation_time} min prep</p>}
                          <p className={food.available ? "available" : "soldout"}>
                            {food.available ? "● Available" : "● Sold Out"}
                          </p>
                          <div className="food-actions">
                            <button onClick={() => editFood(food)}>Edit</button>
                            <button onClick={() => void duplicateFood(food)}>Duplicate</button>
                            <button onClick={() => toggleFood(food.id)}>Stock</button>
                            <button className="danger-btn" onClick={() => deleteFood(food.id)}>Delete</button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {page === "Orders" && (
            <section className="panel">
              <h3>Order Management</h3>
              {ordersLoading ? <p className="muted">Loading orders…</p> : (
                <OrderTable orders={orders} updateOrder={changeOrderStatus} deleteOrder={removeOrder} />
              )}
              <button className="primary-btn top-gap" onClick={createDemoOrder}>+ Add Walk-in Order</button>
            </section>
          )}

          {page === "Kitchen" && (
            <section className="panel">
              <h3>Kitchen Order Display</h3>
              {ordersLoading ? <p className="muted">Loading orders…</p> : (
                <div className="kitchen-grid">
                  {orders.filter((o) => o.status !== "Delivered").map((order) => (
                    <div className="kitchen-card" key={order.id}>
                      <h2>#{order.order_number}</h2>
                      <h3>{order.customer_name}</h3>
                      <p>{order.items_text}</p>
                      <strong>₹{order.total_amount}</strong>
                      <select value={order.status} onChange={(e) => changeOrderStatus(order.id, e.target.value as Order["status"])}>
                        <option>Pending</option>
                        <option>Preparing</option>
                        <option>Delivered</option>
                      </select>
                    </div>
                  ))}
                  {orders.every((o) => o.status === "Delivered") && <p>No active kitchen orders.</p>}
                </div>
              )}
            </section>
          )}

          {page === "Stock" && (
            <section className="panel">
              <h3>Food Availability / Stock</h3>
              <div className="stock-list">
                {foods.map((food) => (
                  <div className="stock-row" key={food.id}>
                    <div><strong>{food.name}</strong><small>{categories.find((c) => c.id === food.category_id)?.name ?? ""}</small></div>
                    <span className={food.available ? "available" : "soldout"}>{food.available ? "Available" : "Sold Out"}</span>
                    <button className="secondary-btn" onClick={() => toggleFood(food.id)}>Change Status</button>
                  </div>
                ))}
                {foods.length === 0 && <p className="muted">No food items yet.</p>}
              </div>
            </section>
          )}

          {page === "Reports" && (
            <section className="panel">
              <h3>Sales Report</h3>
              <div className="stats-grid">
                <Stat title="Total Orders" value={orders.length} icon="🧾" />
                <Stat title="Delivered Orders" value={orders.filter((o) => o.status === "Delivered").length} icon="✅" />
                <Stat title="Delivered Sales" value={`₹${totalSales}`} icon="💰" />
                <Stat title="Pending Orders" value={pendingOrders} icon="⏳" />
              </div>
              <p className="muted">Figures come from your real database orders. Detailed date-range reports and exports arrive in a later phase.</p>
            </section>
          )}

          {page === "QR Menu" && (
            <section className="panel qr-page">
              <h3>Customer Menu Preview</h3>
              <p className="muted">This is a preview of the menu customers can see.</p>
              <div className="customer-menu">
                <div className="customer-header">
                  {restaurant.logo_url && <img className="customer-logo" src={restaurant.logo_url} alt="Logo" />}
                  <h1>{restaurant.name}</h1>
                  <p>{restaurant.address}</p>
                  <small>{restaurant.mobile} {restaurant.opening_hours ? `· ${restaurant.opening_hours}` : ""}</small>
                </div>
                <div className="customer-category-nav" role="navigation" aria-label="Menu categories">
                  {["All", ...allCategoryNames].map((name) => (
                    <button
                      type="button"
                      className={previewCategory === name ? "active" : ""}
                      key={name}
                      onClick={() => setPreviewCategory(name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                {foods
                  .filter((food) => previewCategory === "All" || (categories.find((c) => c.id === food.category_id)?.name ?? "") === previewCategory)
                  .map((food) => {
                    const portion = previewPortions[food.id] ?? "Regular"
                    const quantity = previewQuantities[food.id] ?? 1
                    const selectedModifierNames = previewModifiers[food.id] ?? []
                    const selectedModifiers = selectedModifierNames
                      .map((name) => food.modifiers?.find((modifier) => modifier.name === name))
                      .filter((modifier): modifier is MenuModifier => Boolean(modifier))
                    const updatedPrice = calculateItemPrice(food, portion, selectedModifiers, quantity)
                    return (
                      <div className={`customer-food premium-customer-food ${!food.available ? "is-sold-out" : ""}`} key={food.id}>
                        {food.image_url ? <img src={food.image_url} alt={food.name} /> : <span>🍽️</span>}
                        <div className="customer-food-details">
                          <div className="customer-food-title">
                            <strong>{food.name}</strong>
                            {!food.available && <span className="sold-out-label">Sold Out</span>}
                          </div>
                          {(food.name_ta || food.local_name) && <b className="local-name">{food.name_ta || food.local_name}</b>}
                          <small>{categories.find((c) => c.id === food.category_id)?.name ?? ""} {food.description ? `· ${food.description}` : ""}</small>
                          <div className="premium-badges">
                            {food.best_seller && <span>Best Seller</span>}
                            {food.chef_special && <span>Chef's Special</span>}
                            {food.todays_special && <span>Today's Special</span>}
                            {food.recommended && <span>Recommended</span>}
                            {food.offer_label && <span>{food.offer_label}</span>}
                          </div>
                          {food.portions && food.portions.length > 0 && (
                            <label className="inline-selection">Size
                              <select
                                value={portion}
                                disabled={!food.available}
                                onChange={(e) => setPreviewPortions((old) => ({ ...old, [food.id]: e.target.value as PortionOption['name'] }))}
                              >
                                {food.portions.map((item) => <option key={item.name} value={item.name}>{item.name} · ₹{item.price}</option>)}
                              </select>
                            </label>
                          )}
                          {food.modifiers && food.modifiers.length > 0 && (
                            <div className="customer-modifiers">
                              {food.modifiers.map((modifier) => {
                                const checked = selectedModifierNames.includes(modifier.name)
                                return (
                                  <label key={modifier.name}>
                                    <input
                                      type="checkbox"
                                      disabled={!food.available}
                                      checked={checked}
                                      onChange={(e) => setPreviewModifiers((old) => ({
                                        ...old,
                                        [food.id]: e.target.checked
                                          ? [...selectedModifierNames, modifier.name]
                                          : selectedModifierNames.filter((name) => name !== modifier.name),
                                      }))}
                                    />
                                    {modifier.name} (+₹{modifier.price})
                                  </label>
                                )
                              })}
                            </div>
                          )}
                          <div className="customer-quantity-row">
                            <button
                              type="button"
                              disabled={!food.available || quantity <= 1}
                              onClick={() => setPreviewQuantities((old) => ({ ...old, [food.id]: Math.max(1, quantity - 1) }))}
                              aria-label={`Decrease ${food.name} quantity`}
                            >−</button>
                            <span aria-live="polite">{quantity}</span>
                            <button
                              type="button"
                              disabled={!food.available}
                              onClick={() => setPreviewQuantities((old) => ({ ...old, [food.id]: quantity + 1 }))}
                              aria-label={`Increase ${food.name} quantity`}
                            >+</button>
                          </div>
                        </div>
                        <div className="customer-price-action">
                          <b>₹{updatedPrice}</b>
                          <button
                            type="button"
                            className="primary-btn"
                            disabled={!food.available || previewSubmitting[food.id]}
                            onClick={() => void addPreviewToOrder(food)}
                          >
                            {previewSubmitting[food.id] ? "Adding…" : food.available ? "Add" : "Sold Out"}
                          </button>
                        </div>
                      </div>
                    )
                  })}
              </div>
              <p className="muted">Actual QR code and customer ordering will be added in a later stage.</p>
            </section>
          )}

          {page === "Settings" && (
            <section className="panel">
              <h3>Restaurant Settings</h3>
              <div className="settings-form">
                {settings.logo_url && <img className="settings-logo" src={settings.logo_url} alt="Logo preview" />}
                <label>Restaurant Logo
                  <input type="file" accept="image/*" onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleLogoUpload(file);
                  }} />
                </label>
                <label>Restaurant Name
                  <input value={settings.name} onChange={(e) => setSettings((s) => ({ ...s, name: e.target.value }))} />
                </label>
                <label>Owner Name
                  <input value={settings.owner_name} onChange={(e) => setSettings((s) => ({ ...s, owner_name: e.target.value }))} placeholder="Owner's full name" />
                </label>
                <label>Email
                  <input type="email" value={settings.email} onChange={(e) => setSettings((s) => ({ ...s, email: e.target.value }))} placeholder="Contact email" />
                </label>
                <label>Mobile Number
                  <input value={settings.mobile} onChange={(e) => setSettings((s) => ({ ...s, mobile: e.target.value }))} placeholder="Enter phone number" />
                </label>
                <label>GST Number
                  <input value={settings.gst_number} onChange={(e) => setSettings((s) => ({ ...s, gst_number: e.target.value }))} placeholder="e.g. 29ABCDE1234F1Z5" />
                </label>
                <label>Opening Hours
                  <input value={settings.opening_hours} onChange={(e) => setSettings((s) => ({ ...s, opening_hours: e.target.value }))} placeholder="e.g. 10 AM - 11 PM, all days" />
                </label>
                <label>Restaurant Address
                  <textarea value={settings.address} onChange={(e) => setSettings((s) => ({ ...s, address: e.target.value }))} placeholder="Enter address" />
                </label>
                <button className="primary-btn" onClick={saveSettings} disabled={saveSettingsBusy || logoUploading}>
                  {saveSettingsBusy ? "Saving…" : "Save Settings"}
                </button>
                <p className="muted">Saved permanently to your restaurant's private database record. Logo uploads may need a moment to finish before saving.</p>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}

function Stat({ title, value, icon }: { title: string; value: string | number; icon: string }) {
  return (
    <div className="stat-card">
      <div className="stat-icon">{icon}</div>
      <p>{title}</p>
      <h2>{value}</h2>
    </div>
  );
}

function OrderTable({
  orders,
  updateOrder,
  deleteOrder,
}: {
  orders: Order[]
  updateOrder: (id: string, status: Order["status"]) => void
  deleteOrder?: (id: string) => void
}) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr><th>Order ID</th><th>Customer</th><th>Items</th><th>Amount</th><th>Status</th>{deleteOrder && <th></th>}</tr>
        </thead>
        <tbody>
          {orders.map((order) => (
            <tr key={order.id}>
              <td>#{order.order_number}</td>
              <td>{order.customer_name}</td>
              <td>{order.items_text}</td>
              <td>₹{order.total_amount}</td>
              <td>
                <select value={order.status} onChange={(e) => updateOrder(order.id, e.target.value as Order["status"])}>
                  <option>Pending</option>
                  <option>Preparing</option>
                  <option>Delivered</option>
                </select>
              </td>
              {deleteOrder && (
                <td><button className="text-btn" style={{ color: "#c23b3b" }} onClick={() => deleteOrder(order.id)}>Delete</button></td>
              )}
            </tr>
          ))}
          {orders.length === 0 && <tr><td colSpan={6}>No orders found.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
