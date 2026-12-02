import { useEffect, useMemo, useState } from 'react'
import './index.css'
import { AuthProvider, useAuth } from './lib/auth'
import { supabase, type MenuItem, type MenuCategory, type Order, type Restaurant } from './lib/supabase'
import { useMenu } from './lib/menu'
import { useOrders } from './lib/orders'
import { useImageUpload } from './lib/imageUpload'
import AuthScreen from './components/AuthScreen'

export default function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  )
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

const DEFAULT_CATEGORIES = ["Biriyani", "Tiffin", "Starters", "Drinks", "Desserts", "Meals"]

function Dashboard({ restaurant: initialRestaurant, onSignOut }: { restaurant: Restaurant; onSignOut: () => void }) {
  const { refreshRestaurant } = useAuth()
  const restaurantId = initialRestaurant.id

  const { fetchMenu, addMenuItem, updateMenuItem, toggleMenuItem, deleteMenuItem } = useMenu(restaurantId)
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
  const [foodCategory, setFoodCategory] = useState("Biriyani")
  const [foodDescription, setFoodDescription] = useState("")
  const [foodPrice, setFoodPrice] = useState("")
  const [foodQuantity, setFoodQuantity] = useState("")
  const [foodImage, setFoodImage] = useState("")
  const [foodType, setFoodType] = useState<"veg" | "non-veg">("veg")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saveBusy, setSaveBusy] = useState(false)

  // Food Menu search + filter
  const [search, setSearch] = useState("")
  const [categoryFilter, setCategoryFilter] = useState("All")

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
    if (result.error) {
      setMessage(`Logo upload failed: ${result.error}`)
      return
    }
    setSettings((s) => ({ ...s, logo_url: result.url }))
  }

  async function saveSettings() {
    setSaveSettingsBusy(true)
    const { error } = await supabase
      .from('restaurants')
      .update({
        name: settings.name.trim() || restaurant.name,
        owner_name: settings.owner_name,
        email: settings.email,
        mobile: settings.mobile,
        address: settings.address,
        gst_number: settings.gst_number,
        opening_hours: settings.opening_hours,
        logo_url: settings.logo_url,
      })
      .eq('id', restaurantId)
    setSaveSettingsBusy(false)
    if (error) {
      setMessage(`Could not save settings: ${error.message}`)
      return
    }
    await refreshRestaurant()
    setMessage('Settings saved.')
  }

  function resetFoodForm() {
    setFoodName("")
    setFoodCategory("Biriyani")
    setFoodDescription("")
    setFoodPrice("")
    setFoodQuantity("")
    setFoodImage("")
    setFoodType("veg")
    setEditingId(null)
  }

  async function saveFood() {
    if (!foodName.trim() || !foodPrice || Number(foodPrice) <= 0) {
      setMessage("Food name and valid price are required.")
      return
    }
    if (foodQuantity !== "" && Number(foodQuantity) < 0) {
      setMessage("Food quantity cannot be negative.")
      return
    }
    setSaveBusy(true)
    const input = {
      name: foodName.trim(),
      category: foodCategory,
      description: foodDescription.trim(),
      price: Number(foodPrice),
      ...(foodQuantity !== "" ? { quantity: Number(foodQuantity) } : {}),
      imageUrl: foodImage,
      foodType,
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
    setFoodCategory(categories.find((c) => c.id === food.category_id)?.name ?? "Biriyani")
    setFoodDescription(food.description)
    setFoodPrice(String(food.price))
    setFoodQuantity(food.quantity != null ? String(food.quantity) : "")
    setFoodImage(food.image_url)
    setFoodType(food.food_type)
    setEditingId(food.id)
    setPage("Food Menu")
    setMessage("")
  }

  async function deleteFood(id: string) {
    if (confirm("Delete this food item?")) {
      const result = await deleteMenuItem(id)
      if (result.error) {
        setMessage(`Delete failed: ${result.error}`)
        return
      }
      setFoods((old) => old.filter((food) => food.id !== id))
      setMessage("Food deleted.")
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
    return foods.filter((food) => {
      const matchesSearch = !q || food.name.toLowerCase().includes(q) || food.description.toLowerCase().includes(q)
      const categoryName = categories.find((c) => c.id === food.category_id)?.name ?? "Uncategorised"
      const matchesCategory = categoryFilter === "All" || categoryName === categoryFilter
      return matchesSearch && matchesCategory
    })
  }, [foods, categories, search, categoryFilter])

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
          <button className="text-btn signout-btn" onClick={onSignOut}>Sign Out</button>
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
                    <select value={foodType} onChange={(e) => setFoodType(e.target.value as "veg" | "non-veg")}>
                      <option value="veg">🌿 Veg</option>
                      <option value="non-veg">🍗 Non-Veg</option>
                    </select>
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

                {foodImage && <img className="upload-preview" src={foodImage} alt="Food preview" />}

                <div className="form-actions">
                  <button className="primary-btn" onClick={saveFood} disabled={saveBusy || uploading}>
                    {saveBusy ? "Saving…" : editingId ? "Update Food" : "Add Food"}
                  </button>
                  <button className="secondary-btn" onClick={resetFoodForm}>Clear</button>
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
                            <span className={`food-type-tag ${food.food_type}`}>{food.food_type === "veg" ? "● Veg" : "● Non-Veg"}</span>
                          </div>
                          <h4>{food.name}</h4>
                          {food.description && <p className="muted food-desc">{food.description}</p>}
                          <strong>₹{food.price}</strong>
                          {food.quantity != null && <p className="muted">Qty: {food.quantity}</p>}
                          <p className={food.available ? "available" : "soldout"}>
                            {food.available ? "● Available" : "● Sold Out"}
                          </p>
                          <div className="food-actions">
                            <button onClick={() => editFood(food)}>Edit</button>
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
                {foods.filter((food) => food.available).map((food) => (
                  <div className="customer-food" key={food.id}>
                    {food.image_url ? <img src={food.image_url} alt={food.name} /> : <span>🍽️</span>}
                    <div>
                      <strong>{food.name}</strong>
                      <small>{categories.find((c) => c.id === food.category_id)?.name ?? ""} {food.description ? `· ${food.description}` : ""}</small>
                    </div>
                    <b>₹{food.price}</b>
                  </div>
                ))}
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
