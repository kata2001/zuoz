import { FormEvent, useEffect, useState } from "react";
import {
  buildOrderTxtContent,
  buildOrderTxtFileName,
  formatUsdMinorUnits
} from "@bot-tele/shared";
import { adminRequest, login, uploadPlanIcon } from "./api.js";

type Summary = { totals: { productsCount: number; plansCount: number; usersCount: number; ordersCount: number; availableStockCount: number; soldStockCount: number; }; };
type Product = { id: string; slug: string; iconUrl?: string | null; name: string; descriptionHtml?: string; isVisible: boolean; sortOrder: number; plansCount: number; };
type Plan = { id: string; productId: string | null; productName: string | null; slug: string; iconUrl?: string | null; name: string; descriptionHtml?: string; defaultPriceVnd: string; deliveryType: string; isVisible: boolean; stockCount: number; };
type UserItem = { id: string; loginName?: string | null; telegramUserId?: string | null; username?: string | null; firstName?: string | null; lastName?: string | null; isOrderBlocked: boolean; wallet?: { balanceVnd: string; } | null; ordersCount: number; apiToken?: string | null; apiTokenCreatedAt?: string | null; apiTokenLastUsedAt?: string | null; createdAt: string; };
type UserListResponse = { items: UserItem[]; total: number; page: number; pageSize: number; totalPages: number; };
type Order = { id: string; loginName?: string | null; username?: string | null; telegramUserId?: string | null; planName: string; totalVnd: string; quantity: number; status: string; createdAt: string; deliveredPreview?: string | null; };
type OrderDetail = Order & { deliveredPayload?: string | null; };
type TopupItem = {
  id: string;
  paymentMethodCode: string;
  requestedAmountVnd: string;
  expectedWalletCreditVnd: string;
  status: string;
  transactionId?: string | null;
  paymentReference?: string | null;
  sourceCoin?: string | null;
  sourceNetwork?: string | null;
  sourceAmountUsdtMicro?: string | null;
  depositAddress?: string | null;
  depositAddressTag?: string | null;
  expiresAt?: string | null;
  createdAt: string;
  updatedAt?: string | null;
  completedAt?: string | null;
  telegramUserId?: string | null;
  username?: string | null;
  loginName?: string | null;
};
type TopupListResponse = { items: TopupItem[]; total: number; page: number; pageSize: number; totalPages: number; };
type StockResponse = { counts: Array<{ status: string; _count: { _all: number; }; }>; };
type StockExportResponse = {
  ok: true;
  planId: string;
  scope: "sold" | "unsold";
  planName: string;
  exportedCount: number;
  itemsText: string;
};
type StockDeleteResponse = {
  ok: true;
  planId: string;
  requestedCount: number;
  matchedValueCount: number;
  deletedCount: number;
  protectedCount: number;
  missingCount: number;
};
type PaymentMethod = { methodCode: string; displayName: string; isEnabled: boolean; providerConfig: Record<string, unknown>; };
type DepositAddress = {
  id: string;
  providerCode: string;
  coin: string;
  network: string;
  address: string;
  addressTag: string;
  label?: string | null;
  status: string;
  currentTopupRequestId?: string | null;
};
type NetworkSettingsForm = {
  displayName: string;
  isEnabled: boolean;
  coin: string;
  network: string;
  tokenContract: string;
  apiBaseUrl: string;
  rpcUrl: string;
  topupTtlMinutes: string;
  addressReuseCooldownMinutes: string;
  pollIntervalMs: string;
  minConfirmations: string;
  lookbackBlocks: string;
  addressesText: string;
};
type LoginState = { username: string; password: string; };
type AdminView = "dashboard" | "catalog" | "stock" | "topups" | "users" | "orders" | "settings";
type UserFilters = { q: string; orderBlocked: "all" | "true" | "false"; page: number; pageSize: number; };
type TopupFilters = { q: string; page: number; pageSize: number; };

const TOKEN_KEY = "bot-tele-admin-token";
const USERNAME_KEY = "bot-tele-admin-username";
const STANDALONE_GROUP_ID = "standalone";
const ALL_GROUP_ID = "all";
const VIEW_META: Record<AdminView, { title: string; description: string }> = {
  dashboard: { title: "Dashboard", description: "Overview of products, users, orders, and stock." },
  catalog: { title: "Catalog", description: "Manage products and plans in clear groups." },
  stock: { title: "Stock", description: "Import, export, and delete stock lines for a selected plan." },
  topups: { title: "Top-Up", description: "Review recent top-up requests, users, amounts, addresses, and statuses." },
  users: { title: "Users", description: "Search users, adjust wallet balance, and manage one API token per user." },
  orders: { title: "Orders", description: "Review recent orders and delivered payload previews." },
  settings: { title: "Settings", description: "Configure TRC20/BEP20 top-up networks and import deposit address pools." }
};

export default function App() {
  const [token, setToken] = useState<string>(() => localStorage.getItem(TOKEN_KEY) ?? "");
  const [adminUsername, setAdminUsername] = useState<string>(() => localStorage.getItem(USERNAME_KEY) ?? "");
  const [loginState, setLoginState] = useState<LoginState>({ username: "admin", password: "admin123" });
  const [activeView, setActiveView] = useState<AdminView>("dashboard");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [topupsPage, setTopupsPage] = useState<TopupListResponse | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<OrderDetail | null>(null);
  const [usersPage, setUsersPage] = useState<UserListResponse | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [depositAddresses, setDepositAddresses] = useState<DepositAddress[]>([]);
  const [trc20Form, setTrc20Form] = useState<NetworkSettingsForm>(emptyNetworkSettingsForm("usdt_trc20"));
  const [bep20Form, setBep20Form] = useState<NetworkSettingsForm>(emptyNetworkSettingsForm("usdt_bep20"));
  const [selectedCatalogGroupId, setSelectedCatalogGroupId] = useState<string>(ALL_GROUP_ID);
  const [selectedStockPlanId, setSelectedStockPlanId] = useState("");
  const [stock, setStock] = useState<StockResponse | null>(null);
  const [productForm, setProductForm] = useState({ name: "", slug: "", iconUrl: "", descriptionHtml: "" });
  const [createProductIconFile, setCreateProductIconFile] = useState<File | null>(null);
  const [planForm, setPlanForm] = useState({ productId: "", name: "", slug: "", iconUrl: "", descriptionHtml: "", defaultPriceVnd: "", deliveryType: "code" });
  const [createPlanIconFile, setCreatePlanIconFile] = useState<File | null>(null);
  const [productNameInputs, setProductNameInputs] = useState<Record<string, string>>({});
  const [productDescriptionInputs, setProductDescriptionInputs] = useState<Record<string, string>>({});
  const [productIconInputs, setProductIconInputs] = useState<Record<string, string>>({});
  const [productIconFiles, setProductIconFiles] = useState<Record<string, File | null>>({});
  const [planNameInputs, setPlanNameInputs] = useState<Record<string, string>>({});
  const [planDescriptionInputs, setPlanDescriptionInputs] = useState<Record<string, string>>({});
  const [planProductInputs, setPlanProductInputs] = useState<Record<string, string>>({});
  const [planIconInputs, setPlanIconInputs] = useState<Record<string, string>>({});
  const [planIconFiles, setPlanIconFiles] = useState<Record<string, File | null>>({});
  const [planPriceInputs, setPlanPriceInputs] = useState<Record<string, string>>({});
  const [stockText, setStockText] = useState("");
  const [deleteStockText, setDeleteStockText] = useState("");
  const [walletInputs, setWalletInputs] = useState<Record<string, string>>({});
  const [userSearchInput, setUserSearchInput] = useState("");
  const [topupSearchInput, setTopupSearchInput] = useState("");
  const [orderSearchInput, setOrderSearchInput] = useState("");
  const [userFilters, setUserFilters] = useState<UserFilters>({ q: "", orderBlocked: "all", page: 1, pageSize: 20 });
  const [topupFilters, setTopupFilters] = useState<TopupFilters>({ q: "", page: 1, pageSize: 20 });
  const [orderQuery, setOrderQuery] = useState("");

  useEffect(() => {
    if (!token) return;
    if (activeView === "dashboard" && !summary) { void loadSummary(); return; }
    if ((activeView === "catalog" || activeView === "stock") && products.length === 0) { void loadCatalog(); return; }
    if (activeView === "topups" && !topupsPage) void loadTopups();
    if (activeView === "settings" && paymentMethods.length === 0) void loadPaymentMethods();
  }, [token, activeView]);

  useEffect(() => {
    if (!token || activeView !== "users") return;
    void loadUsers();
  }, [token, activeView, userFilters.page, userFilters.pageSize, userFilters.orderBlocked, userFilters.q]);

  useEffect(() => {
    if (!token || activeView !== "topups") return;
    void loadTopups();
  }, [token, activeView, topupFilters.page, topupFilters.pageSize, topupFilters.q]);

  useEffect(() => {
    if (!token || activeView !== "orders") return;
    void loadOrders();
  }, [token, activeView, orderQuery]);

  useEffect(() => {
    if (!token || activeView !== "stock" || !selectedStockPlanId) return;
    void loadStock(selectedStockPlanId);
  }, [token, activeView, selectedStockPlanId]);

  async function loadSummary() {
    if (!token) return;
    setBusy(true);
    try { setSummary(await adminRequest<Summary>("/admin/dashboard/summary", token)); }
    catch (error) { setMessage(renderError(error)); }
    finally { setBusy(false); }
  }

  async function loadCatalog() {
    if (!token) return;
    setBusy(true);
    try {
      const [productsData, plansData] = await Promise.all([
        adminRequest<Product[]>("/admin/products", token),
        adminRequest<Plan[]>("/admin/plans", token)
      ]);
      setProducts(productsData);
      setPlans(plansData);
      setProductNameInputs(() =>
        Object.fromEntries(productsData.map((product) => [product.id, product.name]))
      );
      setProductDescriptionInputs(() =>
        Object.fromEntries(productsData.map((product) => [product.id, product.descriptionHtml ?? ""]))
      );
      setProductIconInputs(() =>
        Object.fromEntries(productsData.map((product) => [product.id, product.iconUrl ?? ""]))
      );
      setProductIconFiles({});
      setPlanNameInputs(() =>
        Object.fromEntries(plansData.map((plan) => [plan.id, plan.name]))
      );
      setPlanDescriptionInputs(() =>
        Object.fromEntries(plansData.map((plan) => [plan.id, plan.descriptionHtml ?? ""]))
      );
      setPlanProductInputs(() =>
        Object.fromEntries(plansData.map((plan) => [plan.id, plan.productId ?? ""]))
      );
      setPlanIconInputs(() =>
        Object.fromEntries(plansData.map((plan) => [plan.id, plan.iconUrl ?? ""]))
      );
      setPlanIconFiles({});
      setPlanPriceInputs(() =>
        Object.fromEntries(plansData.map((plan) => [plan.id, formatMoney(plan.defaultPriceVnd)]))
      );
      if (!selectedStockPlanId || !plansData.some((plan) => plan.id === selectedStockPlanId)) setSelectedStockPlanId(plansData[0]?.id ?? "");
      if (selectedCatalogGroupId !== ALL_GROUP_ID && selectedCatalogGroupId !== STANDALONE_GROUP_ID && !productsData.some((product) => product.id === selectedCatalogGroupId)) setSelectedCatalogGroupId(ALL_GROUP_ID);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function loadUsers() {
    if (!token) return;
    setBusy(true);
    try {
      const params = new URLSearchParams({ page: String(userFilters.page), pageSize: String(userFilters.pageSize) });
      if (userFilters.q) params.set("q", userFilters.q);
      if (userFilters.orderBlocked !== "all") params.set("orderBlocked", userFilters.orderBlocked);
      setUsersPage(await adminRequest<UserListResponse>(`/admin/users?${params.toString()}`, token));
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function loadOrders() {
    if (!token) return;
    setBusy(true);
    try {
      const params = new URLSearchParams();
      if (orderQuery) {
        params.set("q", orderQuery);
      }
      const suffix = params.size > 0 ? `?${params.toString()}` : "";
      setOrders(await adminRequest<Order[]>(`/admin/orders${suffix}`, token));
    }
    catch (error) { setMessage(renderError(error)); }
    finally { setBusy(false); }
  }

  async function loadTopups() {
    if (!token) return;
    setBusy(true);
    try {
      const params = new URLSearchParams({
        page: String(topupFilters.page),
        pageSize: String(topupFilters.pageSize)
      });
      if (topupFilters.q) {
        params.set("q", topupFilters.q);
      }
      setTopupsPage(await adminRequest<TopupListResponse>(`/admin/topups?${params.toString()}`, token));
    }
    catch (error) { setMessage(renderError(error)); }
    finally { setBusy(false); }
  }

  async function handleOpenOrder(orderId: string) {
    if (!token) return;
    setBusy(true);
    try {
      setSelectedOrder(await adminRequest<OrderDetail>(`/admin/orders/${orderId}`, token));
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadOrder(orderId: string) {
    if (!token) return;
    setBusy(true);
    try {
      const order =
        selectedOrder?.id === orderId
          ? selectedOrder
          : await adminRequest<OrderDetail>(`/admin/orders/${orderId}`, token);

      if (selectedOrder?.id !== orderId) {
        setSelectedOrder(order);
      }

      downloadTextFile(
        buildOrderTxtFileName(order.id),
        buildOrderTxtContent({
          orderId: order.id,
          planName: order.planName,
          status: order.status,
          quantity: order.quantity,
          totalVnd: order.totalVnd,
          createdAt: order.createdAt,
          deliveredPayload: order.deliveredPayload
        })
      );
      setMessage(`Downloaded order ${order.id}.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function loadPaymentMethods() {
    if (!token) return;
    setBusy(true);
    try {
      const methods = await adminRequest<PaymentMethod[]>("/admin/settings/payment-methods", token);
      setPaymentMethods(methods);
      const trc20 = methods.find((method) => method.methodCode === "usdt_trc20");
      const bep20 = methods.find((method) => method.methodCode === "usdt_bep20");
      setTrc20Form(trc20 ? mapNetworkForm("usdt_trc20", trc20) : emptyNetworkSettingsForm("usdt_trc20"));
      setBep20Form(bep20 ? mapNetworkForm("usdt_bep20", bep20) : emptyNetworkSettingsForm("usdt_bep20"));
      setDepositAddresses(await adminRequest<DepositAddress[]>("/admin/deposit-addresses", token));
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function loadStock(planId: string) {
    if (!token) return;
    setBusy(true);
    try { setStock(await adminRequest<StockResponse>(`/admin/plans/${planId}/stock`, token)); }
    catch (error) { setMessage(renderError(error)); }
    finally { setBusy(false); }
  }

  async function handleLoginSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await login(loginState.username, loginState.password);
      localStorage.setItem(TOKEN_KEY, result.token ?? "");
      localStorage.setItem(USERNAME_KEY, result.username ?? loginState.username);
      setToken(result.token ?? "");
      setAdminUsername(result.username ?? loginState.username);
      setMessage("");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleRefresh() {
    switch (activeView) {
      case "dashboard": await loadSummary(); break;
      case "catalog": await loadCatalog(); break;
      case "stock": await loadCatalog(); if (selectedStockPlanId) await loadStock(selectedStockPlanId); break;
      case "topups": await loadTopups(); break;
      case "users": await loadUsers(); break;
      case "orders": await loadOrders(); break;
      case "settings": await loadPaymentMethods(); break;
    }
  }

  async function handleCreateProduct(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const uploadedIconUrl = createProductIconFile
        ? (await uploadPlanIcon(token, createProductIconFile)).iconUrl
        : productForm.iconUrl;

      await adminRequest("/admin/products", token, {
        method: "POST",
        body: JSON.stringify({
          ...productForm,
          iconUrl: uploadedIconUrl || null
        })
      });
      setProductForm({ name: "", slug: "", iconUrl: "", descriptionHtml: "" });
      setCreateProductIconFile(null);
      await Promise.all([loadCatalog(), loadSummary()]);
      setMessage("Product created.");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePlan(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const uploadedIconUrl = createPlanIconFile
        ? (await uploadPlanIcon(token, createPlanIconFile)).iconUrl
        : planForm.iconUrl;

      await adminRequest("/admin/plans", token, {
        method: "POST",
        body: JSON.stringify({
          ...planForm,
          iconUrl: uploadedIconUrl || null,
          defaultPriceUsd: planForm.defaultPriceVnd,
          productId: planForm.productId || null
        })
      });
      setPlanForm({ productId: "", name: "", slug: "", iconUrl: "", descriptionHtml: "", defaultPriceVnd: "", deliveryType: "code" });
      setCreatePlanIconFile(null);
      await Promise.all([loadCatalog(), loadSummary()]);
      setMessage("Plan created.");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteProduct(id: string) {
    setBusy(true);
    try {
      await adminRequest(`/admin/products/${id}`, token, { method: "DELETE" });
      await Promise.all([loadCatalog(), loadSummary()]);
      setMessage("Product deleted.");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeletePlan(id: string) {
    setBusy(true);
    try {
      await adminRequest(`/admin/plans/${id}`, token, { method: "DELETE" });
      await Promise.all([loadCatalog(), loadSummary()]);
      setMessage("Plan deleted.");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleProduct(product: Product) {
    setBusy(true);
    try {
      await adminRequest(`/admin/products/${product.id}`, token, { method: "PATCH", body: JSON.stringify({ isVisible: !product.isVisible }) });
      await loadCatalog();
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePlan(plan: Plan) {
    setBusy(true);
    try {
      await adminRequest(`/admin/plans/${plan.id}`, token, { method: "PATCH", body: JSON.stringify({ isVisible: !plan.isVisible }) });
      await loadCatalog();
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateProductDetails(product: Product) {
    const name = productNameInputs[product.id]?.trim();
    if (!name) {
      setMessage("Enter a product name first.");
      return;
    }

    setBusy(true);
    try {
      const uploadedIconUrl = productIconFiles[product.id]
        ? (await uploadPlanIcon(token, productIconFiles[product.id]!)).iconUrl
        : productIconInputs[product.id] ?? "";

      await adminRequest(`/admin/products/${product.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          iconUrl: uploadedIconUrl,
          name,
          descriptionHtml: productDescriptionInputs[product.id] ?? "",
          language: "vi"
        })
      });
      await loadCatalog();
      setMessage(`Updated details for ${name}.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleClearProductIcon(product: Product) {
    setBusy(true);
    try {
      await adminRequest(`/admin/products/${product.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          iconUrl: ""
        })
      });
      await loadCatalog();
      setMessage(`Cleared icon for ${product.name}.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdatePlanDetails(plan: Plan) {
    const name = planNameInputs[plan.id]?.trim();
    if (!name) {
      setMessage("Enter a plan name first.");
      return;
    }

    setBusy(true);
    try {
      const uploadedIconUrl = planIconFiles[plan.id]
        ? (await uploadPlanIcon(token, planIconFiles[plan.id]!)).iconUrl
        : planIconInputs[plan.id] ?? "";

      await adminRequest(`/admin/plans/${plan.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          iconUrl: uploadedIconUrl,
          name,
          descriptionHtml: planDescriptionInputs[plan.id] ?? "",
          language: "vi"
        })
      });
      await loadCatalog();
      setMessage(`Updated details for ${name}.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleClearPlanIcon(plan: Plan) {
    setBusy(true);
    try {
      await adminRequest(`/admin/plans/${plan.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          iconUrl: ""
        })
      });
      await loadCatalog();
      setMessage(`Cleared icon for ${plan.name}.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdatePlanProduct(plan: Plan) {
    setBusy(true);
    try {
      await adminRequest(`/admin/plans/${plan.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          productId: planProductInputs[plan.id] || null
        })
      });
      await loadCatalog();
      setMessage(`Updated product for ${plan.name}.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdatePlanPrice(plan: Plan) {
    const price = planPriceInputs[plan.id]?.trim();
    if (!price) {
      setMessage("Enter a plan price first.");
      return;
    }

    setBusy(true);
    try {
      await adminRequest(`/admin/plans/${plan.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          defaultPriceUsd: price
        })
      });
      await loadCatalog();
      setMessage(`Updated price for ${plan.name}.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleImportStock(event: FormEvent) {
    event.preventDefault();
    if (!selectedStockPlanId) { setMessage("Choose a plan first."); return; }
    setBusy(true);
    try {
      await adminRequest(`/admin/plans/${selectedStockPlanId}/stock/import`, token, { method: "POST", body: JSON.stringify({ itemsText: stockText }) });
      setStockText("");
      await Promise.all([loadStock(selectedStockPlanId), loadSummary(), loadCatalog()]);
      setMessage("Stock imported.");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleExportStock(scope: "sold" | "unsold") {
    if (!selectedStockPlanId) {
      setMessage("Choose a plan first.");
      return;
    }

    setBusy(true);
    try {
      const result = await adminRequest<StockExportResponse>(
        `/admin/plans/${selectedStockPlanId}/stock/export?scope=${scope}`,
        token
      );
      const selectedPlan = plans.find((plan) => plan.id === selectedStockPlanId);

      downloadTextFile(
        `stock-${selectedPlan?.slug ?? selectedStockPlanId}-${result.scope}.txt`,
        result.itemsText
      );
      setMessage(`Exported ${result.exportedCount} ${result.scope} stock lines.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteStock(event: FormEvent) {
    event.preventDefault();
    if (!selectedStockPlanId) {
      setMessage("Choose a plan first.");
      return;
    }

    if (!deleteStockText.trim()) {
      setMessage("Paste at least one stock line to delete.");
      return;
    }

    setBusy(true);
    try {
      const result = await adminRequest<StockDeleteResponse>(
        `/admin/plans/${selectedStockPlanId}/stock/delete`,
        token,
        {
          method: "POST",
          body: JSON.stringify({
            itemsText: deleteStockText
          })
        }
      );

      setDeleteStockText("");
      await Promise.all([loadStock(selectedStockPlanId), loadSummary(), loadCatalog()]);

      const messageParts = [`Deleted ${result.deletedCount} stock rows.`];
      if (result.protectedCount > 0) {
        messageParts.push(`${result.protectedCount} sold/reserved rows were kept.`);
      }
      if (result.missingCount > 0) {
        messageParts.push(`${result.missingCount} lines were not found.`);
      }
      setMessage(messageParts.join(" "));
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleUser(user: UserItem) {
    setBusy(true);
    try {
      await adminRequest(`/admin/users/${user.id}/${user.isOrderBlocked ? "unblock-orders" : "block-orders"}`, token, { method: "POST" });
      await loadUsers();
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleWalletAdjust(userId: string, direction: "credit" | "debit") {
    const amount = walletInputs[userId];
    if (!amount) { setMessage("Enter an amount first."); return; }
    setBusy(true);
    try {
      await adminRequest(`/admin/users/${userId}/wallet-adjustments`, token, { method: "POST", body: JSON.stringify({ direction, amountUsd: amount, note: "Manual admin adjustment" }) });
      setWalletInputs((current) => ({ ...current, [userId]: "" }));
      await Promise.all([loadUsers(), loadSummary()]);
      setMessage("Wallet updated.");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerateUserToken(userId: string) {
    setBusy(true);
    try {
      const result = await adminRequest<{ ok: boolean; apiToken: string }>(`/admin/users/${userId}/api-token/regenerate`, token, { method: "POST" });
      await copyText(result.apiToken);
      await loadUsers();
      setMessage("API token regenerated and copied.");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyToken(apiToken?: string | null) {
    if (!apiToken) { setMessage("This user does not have an API token yet."); return; }
    try { await copyText(apiToken); setMessage("API token copied."); }
    catch (error) { setMessage(renderError(error)); }
  }

  async function handleSaveNetworkSettings(
    event: FormEvent,
    methodCode: "usdt_trc20" | "usdt_bep20",
    form: NetworkSettingsForm
  ) {
    event.preventDefault();
    setBusy(true);
    try {
      await adminRequest(`/admin/settings/payment-methods/${methodCode}`, token, {
        method: "PATCH",
        body: JSON.stringify({
          displayName: form.displayName.trim() || (methodCode === "usdt_trc20" ? "USDT TRC20" : "USDT BEP20"),
          isEnabled: form.isEnabled,
          providerConfig: {
            coin: form.coin.trim().toUpperCase(),
            network: form.network.trim().toUpperCase(),
            tokenContract: form.tokenContract.trim(),
            apiBaseUrl: form.apiBaseUrl.trim(),
            rpcUrl: form.rpcUrl.trim(),
            topupTtlMinutes: Number(form.topupTtlMinutes) || 15,
            addressReuseCooldownMinutes: Number(form.addressReuseCooldownMinutes) || 60,
            pollIntervalMs: Number(form.pollIntervalMs) || 30000,
            minConfirmations: Number(form.minConfirmations) || (methodCode === "usdt_trc20" ? 1 : 3),
            lookbackBlocks: Number(form.lookbackBlocks) || 2500
          }
        })
      });
      await loadPaymentMethods();
      setMessage(`${methodCode} settings saved.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleImportDepositAddresses(
    methodCode: "usdt_trc20" | "usdt_bep20",
    form: NetworkSettingsForm
  ) {
    if (!form.addressesText.trim()) {
      setMessage("Enter at least one deposit address first.");
      return;
    }

    setBusy(true);
    try {
      await adminRequest("/admin/deposit-addresses/import", token, {
        method: "POST",
        body: JSON.stringify({
          methodCode,
          coin: form.coin.trim().toUpperCase(),
          network: form.network.trim().toUpperCase(),
          addressesText: form.addressesText
        })
      });
      if (methodCode === "usdt_trc20") {
        setTrc20Form((current) => ({ ...current, addressesText: "" }));
      } else {
        setBep20Form((current) => ({ ...current, addressesText: "" }));
      }
      await loadPaymentMethods();
      setMessage(`Imported deposit addresses for ${methodCode}.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateDepositAddressStatus(address: DepositAddress, nextStatus: "available" | "disabled") {
    setBusy(true);
    try {
      await adminRequest(`/admin/deposit-addresses/${address.id}`, token, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus })
      });
      await loadPaymentMethods();
      setMessage(`Address ${address.address} updated to ${nextStatus}.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDepositAddress(address: DepositAddress) {
    setBusy(true);
    try {
      await adminRequest(`/admin/deposit-addresses/${address.id}`, token, {
        method: "DELETE"
      });
      await loadPaymentMethods();
      setMessage(`Address ${address.address} deleted.`);
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  function handleLogout() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USERNAME_KEY);
    setToken("");
    setAdminUsername("");
    setMessage("");
    setSummary(null);
    setProducts([]);
    setPlans([]);
    setOrders([]);
    setTopupsPage(null);
    setSelectedOrder(null);
    setUsersPage(null);
    setStock(null);
    setActiveView("dashboard");
  }

  function handleUserSearchSubmit(event: FormEvent) {
    event.preventDefault();
    setUserFilters((current) => ({ ...current, q: userSearchInput.trim(), page: 1 }));
  }

  function handleOrderSearchSubmit(event: FormEvent) {
    event.preventDefault();
    setOrderQuery(orderSearchInput.trim());
  }

  function handleTopupSearchSubmit(event: FormEvent) {
    event.preventDefault();
    setTopupFilters((current) => ({ ...current, q: topupSearchInput.trim(), page: 1 }));
  }

  function handleTopupPageChange(nextPage: number) {
    setTopupFilters((current) => ({ ...current, page: nextPage }));
  }

  function handleUserPageChange(page: number) {
    setUserFilters((current) => ({ ...current, page }));
  }
  if (!token) {
    return (
      <div className="login-shell">
        <form className="login-card" onSubmit={handleLoginSubmit}>
          <p className="eyebrow">Admin login</p>
          <h1>Bot Tele Admin</h1>
          <p>Default dev login is `admin / admin123` unless you changed `.env`.</p>
          <label>
            Username
            <input value={loginState.username} onChange={(event) => setLoginState((current) => ({ ...current, username: event.target.value }))} />
          </label>
          <label>
            Password
            <input type="password" value={loginState.password} onChange={(event) => setLoginState((current) => ({ ...current, password: event.target.value }))} />
          </label>
          <button disabled={busy} type="submit">{busy ? "Signing in..." : "Sign in"}</button>
          {message ? <div className="message error">{message}</div> : null}
        </form>
      </div>
    );
  }

  const standalonePlans = plans.filter((plan) => !plan.productId);
  const selectedCatalogTitle =
    selectedCatalogGroupId === ALL_GROUP_ID ? "All plans" :
    selectedCatalogGroupId === STANDALONE_GROUP_ID ? "Standalone plans" :
    products.find((product) => product.id === selectedCatalogGroupId)?.name ?? "Plans";
  const filteredPlans =
    selectedCatalogGroupId === ALL_GROUP_ID ? plans :
    selectedCatalogGroupId === STANDALONE_GROUP_ID ? standalonePlans :
    plans.filter((plan) => plan.productId === selectedCatalogGroupId);
  const groupedStockOptions = products.map((product) => ({ id: product.id, name: product.name, plans: plans.filter((plan) => plan.productId === product.id) }));
  const selectedStockPlan = plans.find((plan) => plan.id === selectedStockPlanId) ?? null;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-badge">BT</div><div><h1>Bot Tele Admin</h1><p>Logged in as {adminUsername}</p></div></div>
        <nav className="sidebar-nav">
          {(["dashboard", "catalog", "stock", "topups", "users", "orders", "settings"] as AdminView[]).map((view) => (
            <button className={view === activeView ? "nav-button active" : "nav-button"} key={view} onClick={() => setActiveView(view)} type="button">{VIEW_META[view].title}</button>
          ))}
        </nav>
        <button className="secondary" onClick={() => void handleRefresh()} type="button">Refresh current section</button>
        <button className="secondary" onClick={handleLogout} type="button">Logout</button>
      </aside>
      <main className="content">
        <section className="hero">
          <p className="eyebrow">Admin section</p>
          <h2>{VIEW_META[activeView].title}</h2>
          <p>{VIEW_META[activeView].description}</p>
          {message ? <div className="message">{message}</div> : null}
        </section>
        {activeView === "dashboard" ? <section className="grid"><Card label="Products" value={String(summary?.totals.productsCount ?? 0)} /><Card label="Plans" value={String(summary?.totals.plansCount ?? 0)} /><Card label="Users" value={String(summary?.totals.usersCount ?? 0)} /><Card label="Orders" value={String(summary?.totals.ordersCount ?? 0)} /><Card label="Available Stock" value={String(summary?.totals.availableStockCount ?? 0)} /><Card label="Sold Stock" value={String(summary?.totals.soldStockCount ?? 0)} /></section> : null}
        {activeView === "catalog" ? (
          <>
            <section className="two-col">
              <section className="panel"><h3>Create product</h3><form className="stack" onSubmit={handleCreateProduct}><input placeholder="Product name" value={productForm.name} onChange={(event) => setProductForm((current) => ({ ...current, name: event.target.value }))} /><input placeholder="Slug (optional)" value={productForm.slug} onChange={(event) => setProductForm((current) => ({ ...current, slug: event.target.value }))} /><label className="stack"><span>Product icon</span><input accept="image/png,image/jpeg,image/webp" onChange={(event) => setCreateProductIconFile(event.target.files?.[0] ?? null)} type="file" />{createProductIconFile ? <small>Selected: {createProductIconFile.name}</small> : <small>PNG, JPG, or WEBP up to 2MB.</small>}</label><textarea placeholder="Description" value={productForm.descriptionHtml} onChange={(event) => setProductForm((current) => ({ ...current, descriptionHtml: event.target.value }))} /><button disabled={busy} type="submit">Create product</button></form></section>
              <section className="panel"><h3>Create plan</h3><form className="stack" onSubmit={handleCreatePlan}><select value={planForm.productId} onChange={(event) => setPlanForm((current) => ({ ...current, productId: event.target.value }))}><option value="">Standalone</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select><input placeholder="Plan name" value={planForm.name} onChange={(event) => setPlanForm((current) => ({ ...current, name: event.target.value }))} /><input placeholder="Slug (optional)" value={planForm.slug} onChange={(event) => setPlanForm((current) => ({ ...current, slug: event.target.value }))} /><label className="stack"><span>Plan icon</span><input accept="image/png,image/jpeg,image/webp" onChange={(event) => setCreatePlanIconFile(event.target.files?.[0] ?? null)} type="file" />{createPlanIconFile ? <small>Selected: {createPlanIconFile.name}</small> : <small>PNG, JPG, or WEBP up to 2MB.</small>}</label><textarea placeholder="Description" value={planForm.descriptionHtml} onChange={(event) => setPlanForm((current) => ({ ...current, descriptionHtml: event.target.value }))} /><input placeholder="Default price USD (e.g. 1.05)" value={planForm.defaultPriceVnd} onChange={(event) => setPlanForm((current) => ({ ...current, defaultPriceVnd: event.target.value }))} /><select value={planForm.deliveryType} onChange={(event) => setPlanForm((current) => ({ ...current, deliveryType: event.target.value }))}><option value="code">Code</option><option value="account">Account</option><option value="support">Support</option></select><button disabled={busy} type="submit">Create plan</button></form></section>
            </section>
            <section className="panel"><h3>Products</h3><div className="group-pills"><button className={selectedCatalogGroupId === ALL_GROUP_ID ? "pill active" : "pill"} onClick={() => setSelectedCatalogGroupId(ALL_GROUP_ID)} type="button">All plans</button><button className={selectedCatalogGroupId === STANDALONE_GROUP_ID ? "pill active" : "pill"} onClick={() => setSelectedCatalogGroupId(STANDALONE_GROUP_ID)} type="button">Standalone</button>{products.map((product) => <button className={selectedCatalogGroupId === product.id ? "pill active" : "pill"} key={product.id} onClick={() => setSelectedCatalogGroupId(product.id)} type="button">{product.name} ({product.plansCount})</button>)}</div><div className="list">{products.map((product) => <div className="row row-wrap" key={product.id}><div className="stacked-info"><strong>{product.name}</strong><small>{product.slug} - {product.plansCount} plans - {product.isVisible ? "Visible" : "Hidden"}</small>{productIconInputs[product.id] ? <img alt="" src={productIconInputs[product.id]} style={{ width: "40px", height: "40px", objectFit: "cover", borderRadius: "10px", border: "1px solid #d7deea" }} /> : null}</div><div className="stack"><input placeholder="Product name" value={productNameInputs[product.id] ?? product.name} onChange={(event) => setProductNameInputs((current) => ({ ...current, [product.id]: event.target.value }))} /><label className="stack"><span>Product icon</span><input accept="image/png,image/jpeg,image/webp" onChange={(event) => setProductIconFiles((current) => ({ ...current, [product.id]: event.target.files?.[0] ?? null }))} type="file" />{productIconFiles[product.id] ? <small>Selected: {productIconFiles[product.id]?.name}</small> : <small>{productIconInputs[product.id] ? "Current icon saved." : "No icon yet."}</small>}</label><textarea placeholder="Product description" value={productDescriptionInputs[product.id] ?? product.descriptionHtml ?? ""} onChange={(event) => setProductDescriptionInputs((current) => ({ ...current, [product.id]: event.target.value }))} /><div className="row-actions"><button disabled={busy} onClick={() => void handleUpdateProductDetails(product)} type="button">Save details</button>{productIconInputs[product.id] ? <button className="secondary" disabled={busy} onClick={() => void handleClearProductIcon(product)} type="button">Clear icon</button> : null}</div></div><div className="row-actions"><button className="secondary" onClick={() => void handleToggleProduct(product)} type="button">{product.isVisible ? "Hide" : "Show"}</button><button className="danger" onClick={() => void handleDeleteProduct(product.id)} type="button">Delete</button></div></div>)}</div></section>
            <section className="panel"><h3>{selectedCatalogTitle}</h3><div className="list">{filteredPlans.map((plan) => <div className="row row-wrap" key={plan.id}><div className="stacked-info"><strong>{plan.name}</strong><small>Plan ID: {plan.id} - {plan.productName ?? "Standalone"} - ${formatMoney(plan.defaultPriceVnd)} USD - {plan.stockCount} stock - {plan.isVisible ? "Visible" : "Hidden"}</small>{planIconInputs[plan.id] ? <img alt="" src={planIconInputs[plan.id]} style={{ width: "40px", height: "40px", objectFit: "cover", borderRadius: "10px", border: "1px solid #d7deea" }} /> : null}</div><div className="stack"><input placeholder="Plan name" value={planNameInputs[plan.id] ?? plan.name} onChange={(event) => setPlanNameInputs((current) => ({ ...current, [plan.id]: event.target.value }))} /><label className="stack"><span>Plan icon</span><input accept="image/png,image/jpeg,image/webp" onChange={(event) => setPlanIconFiles((current) => ({ ...current, [plan.id]: event.target.files?.[0] ?? null }))} type="file" />{planIconFiles[plan.id] ? <small>Selected: {planIconFiles[plan.id]?.name}</small> : <small>{planIconInputs[plan.id] ? "Current icon saved." : "No icon yet."}</small>}</label><textarea placeholder="Plan description" value={planDescriptionInputs[plan.id] ?? plan.descriptionHtml ?? ""} onChange={(event) => setPlanDescriptionInputs((current) => ({ ...current, [plan.id]: event.target.value }))} /><div className="row-actions"><button disabled={busy} onClick={() => void handleUpdatePlanDetails(plan)} type="button">Save details</button>{planIconInputs[plan.id] ? <button className="secondary" disabled={busy} onClick={() => void handleClearPlanIcon(plan)} type="button">Clear icon</button> : null}</div></div><div className="stack"><select value={planProductInputs[plan.id] ?? plan.productId ?? ""} onChange={(event) => setPlanProductInputs((current) => ({ ...current, [plan.id]: event.target.value }))}><option value="">Standalone</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select><button className="secondary" disabled={busy} onClick={() => void handleUpdatePlanProduct(plan)} type="button">Save product</button></div><div className="inline-form"><input placeholder="Price USD" value={planPriceInputs[plan.id] ?? formatMoney(plan.defaultPriceVnd)} onChange={(event) => setPlanPriceInputs((current) => ({ ...current, [plan.id]: event.target.value }))} /><button disabled={busy} onClick={() => void handleUpdatePlanPrice(plan)} type="button">Save price</button></div><div className="row-actions"><button className="secondary" onClick={() => void handleTogglePlan(plan)} type="button">{plan.isVisible ? "Hide" : "Show"}</button><button className="danger" onClick={() => void handleDeletePlan(plan.id)} type="button">Delete</button></div></div>)}{filteredPlans.length === 0 ? <div className="empty-state">No plans in this group yet.</div> : null}</div></section>
          </>
        ) : null}
        {activeView === "stock" ? (
          <section className="two-col">
            <section className="panel"><h3>Import stock</h3><form className="stack" onSubmit={handleImportStock}><select value={selectedStockPlanId} onChange={(event) => setSelectedStockPlanId(event.target.value)}><option value="">Choose plan</option>{groupedStockOptions.map((group) => group.plans.length > 0 ? <optgroup key={group.id} label={group.name}>{group.plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</optgroup> : null)}{standalonePlans.length > 0 ? <optgroup label="Standalone">{standalonePlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name}</option>)}</optgroup> : null}</select><textarea className="tall" placeholder="One stock line per row" value={stockText} onChange={(event) => setStockText(event.target.value)} /><button disabled={busy} type="submit">Import stock</button></form><div className="meta-grid">{stock?.counts.map((item) => <div className="mini-card" key={item.status}><strong>{item.status}</strong><span>{item._count._all}</span></div>)}</div></section>
            <section className="panel"><h3>Manage stock</h3><div className="stacked-info"><strong>{selectedStockPlan?.name ?? "Choose a plan"}</strong><small>{selectedStockPlan ? `Plan ID: ${selectedStockPlan.id} - ${selectedStockPlan.productName ?? "Standalone"} - ${selectedStockPlan.stockCount} total stock rows` : "Select a plan first to export or delete stock."}</small></div><div className="row-actions"><button disabled={busy || !selectedStockPlanId} onClick={() => void handleExportStock("unsold")} type="button">Export unsold stock</button><button className="secondary" disabled={busy || !selectedStockPlanId} onClick={() => void handleExportStock("sold")} type="button">Export sold stock</button></div><form className="stack" onSubmit={handleDeleteStock}><textarea className="tall" placeholder="Paste stock lines to delete, one line per row" value={deleteStockText} onChange={(event) => setDeleteStockText(event.target.value)} /><div className="row-actions"><button className="danger" disabled={busy || !selectedStockPlanId} type="submit">Delete matching stock</button></div></form><div className="message">Delete only removes matching <strong>available</strong> or <strong>disabled</strong> rows. Sold and reserved rows are kept.</div></section>
          </section>
        ) : null}
        {activeView === "topups" ? (
          <>
            <section className="panel"><h3>Search top-ups</h3><form className="filters" onSubmit={handleTopupSearchSubmit}><input placeholder="Search by request ID, username, login name, or Telegram ID" value={topupSearchInput} onChange={(event) => setTopupSearchInput(event.target.value)} /><select value={String(topupFilters.pageSize)} onChange={(event) => setTopupFilters((current) => ({ ...current, pageSize: Number(event.target.value), page: 1 }))}><option value="20">20 per page</option><option value="50">50 per page</option><option value="100">100 per page</option></select><button disabled={busy} type="submit">Search</button></form></section>
            <section className="panel">
            <div className="panel-toolbar"><h3>Top-up requests</h3><small>{topupsPage ? `${topupsPage.total} requests found` : "No top-up result yet"}</small></div>
            <div className="list">
              {(topupsPage?.items ?? []).map((topup) => (
                <div className="row row-wrap" key={topup.id}>
                  <div className="stacked-info">
                    <div className="row-actions"><strong>{topup.username || topup.loginName || topup.telegramUserId || `Top-up #${topup.id}`}</strong><span className={`status-badge status-${topup.status}`}>{humanizeTopupStatus(topup.status)}</span></div>
                    <small>
                      Request #{topup.id} - {topup.paymentMethodCode} - {topup.sourceNetwork || "-"} - Login: {topup.loginName || "-"} - Telegram: {topup.telegramUserId || "-"}
                    </small>
                    <small>
                      Wallet credit: ${formatMoney(topup.expectedWalletCreditVnd)} USD - Requested: ${formatMoney(topup.requestedAmountVnd)} USD
                    </small>
                    <small>
                      Address: {topup.depositAddress || "-"}
                      {topup.depositAddressTag ? ` - Tag: ${topup.depositAddressTag}` : ""}
                    </small>
                    <small>
                      Created: {formatDateTime(topup.createdAt)} - Expires: {formatDateTime(topup.expiresAt)} - Completed: {formatDateTime(topup.completedAt)}
                    </small>
                    {topup.transactionId ? <code>TX: {topup.transactionId}</code> : null}
                  </div>
                </div>
              ))}
              {!topupsPage?.items.length ? <div className="empty-state">No top-up requests found.</div> : null}
            </div>
            <div className="pager"><button className="secondary" disabled={!topupsPage || topupsPage.page <= 1 || busy} onClick={() => handleTopupPageChange((topupsPage?.page ?? 1) - 1)} type="button">Prev</button><span>Page {topupsPage?.page ?? 1} / {topupsPage?.totalPages ?? 1}</span><button className="secondary" disabled={!topupsPage || topupsPage.page >= topupsPage.totalPages || busy} onClick={() => handleTopupPageChange((topupsPage?.page ?? 1) + 1)} type="button">Next</button></div>
          </section>
          </>
        ) : null}
        {activeView === "users" ? (
          <>
            <section className="panel"><h3>Search users</h3><form className="filters" onSubmit={handleUserSearchSubmit}><input placeholder="Search username or Telegram ID" value={userSearchInput} onChange={(event) => setUserSearchInput(event.target.value)} /><select value={userFilters.orderBlocked} onChange={(event) => setUserFilters((current) => ({ ...current, orderBlocked: event.target.value as UserFilters["orderBlocked"], page: 1 }))}><option value="all">All users</option><option value="false">Only active users</option><option value="true">Only blocked users</option></select><select value={String(userFilters.pageSize)} onChange={(event) => setUserFilters((current) => ({ ...current, pageSize: Number(event.target.value), page: 1 }))}><option value="20">20 per page</option><option value="50">50 per page</option><option value="100">100 per page</option></select><button disabled={busy} type="submit">Search</button></form></section>
            <section className="panel"><div className="panel-toolbar"><h3>Users</h3><small>{usersPage ? `${usersPage.total} users found` : "No search result yet"}</small></div><div className="list">{(usersPage?.items ?? []).map((user) => <div className="row row-wrap" key={user.id}><div className="stacked-info"><strong>{user.loginName || user.username || "(no user label)"}</strong><small>Login: {user.loginName || "No web login"} - Telegram: {user.telegramUserId || "Not linked"} - Name: {formatUserName(user)} - Balance: ${formatMoney(user.wallet?.balanceVnd ?? "0")} USD - Orders: {user.ordersCount}</small><small>Created: {formatDateTime(user.createdAt)} - Last token use: {formatDateTime(user.apiTokenLastUsedAt)}</small><div className="token-box"><span>API token</span><code>{user.apiToken ?? "No token yet"}</code></div></div><div className="inline-form wide-actions"><input placeholder="Amount USD (e.g. 1.05)" value={walletInputs[user.id] ?? ""} onChange={(event) => setWalletInputs((current) => ({ ...current, [user.id]: event.target.value }))} /><button onClick={() => void handleWalletAdjust(user.id, "credit")} type="button">Add money</button><button className="secondary" onClick={() => void handleWalletAdjust(user.id, "debit")} type="button">Debit</button><button className="secondary" onClick={() => void handleToggleUser(user)} type="button">{user.isOrderBlocked ? "Unblock orders" : "Block orders"}</button><button className="secondary" onClick={() => void handleCopyToken(user.apiToken)} type="button">Copy token</button><button className="danger" onClick={() => void handleRegenerateUserToken(user.id)} type="button">Regenerate token</button></div></div>)}{!usersPage?.items.length ? <div className="empty-state">No users match this search.</div> : null}</div><div className="pager"><button className="secondary" disabled={!usersPage || usersPage.page <= 1 || busy} onClick={() => handleUserPageChange((usersPage?.page ?? 1) - 1)} type="button">Prev</button><span>Page {usersPage?.page ?? 1} / {usersPage?.totalPages ?? 1}</span><button className="secondary" disabled={!usersPage || usersPage.page >= usersPage.totalPages || busy} onClick={() => handleUserPageChange((usersPage?.page ?? 1) + 1)} type="button">Next</button></div></section>
          </>
        ) : null}
        {activeView === "orders" ? (
          <>
            <section className="panel">
              <h3>Search orders</h3>
              <form className="filters" onSubmit={handleOrderSearchSubmit}>
                <input
                  placeholder="Search public order ID or user"
                  value={orderSearchInput}
                  onChange={(event) => setOrderSearchInput(event.target.value)}
                />
                <button disabled={busy} type="submit">Search</button>
              </form>
            </section>
            <section className="two-col">
              <section className="panel">
              <h3>Orders</h3>
              <div className="list">
                {orders.map((order) => (
                  <div className="row row-wrap" key={order.id}>
                    <div className="stacked-info">
                      <strong>{order.planName}</strong>
                      <small>Order ID: {order.id}</small>
                      <small>
                        User: {order.loginName || order.username || order.telegramUserId || "Unknown user"} - Total: $
                        {formatMoney(order.totalVnd)} USD - Qty: {order.quantity} - Status: {order.status}
                      </small>
                      <small>Created: {formatDateTime(order.createdAt)}</small>
                      {order.deliveredPreview ? <code>{order.deliveredPreview}</code> : null}
                    </div>
                    <div className="row-actions">
                      <button className="secondary" disabled={busy} onClick={() => void handleOpenOrder(order.id)} type="button">
                        Open
                      </button>
                      <button disabled={busy} onClick={() => void handleDownloadOrder(order.id)} type="button">
                        Download TXT
                      </button>
                    </div>
                  </div>
                ))}
                {orders.length === 0 ? <div className="empty-state">No orders yet.</div> : null}
              </div>
            </section>
              <section className="panel">
              <h3>Order detail</h3>
              {selectedOrder ? (
                <div className="stack">
                  <div className="stacked-info">
                    <strong>{selectedOrder.planName}</strong>
                    <small>Order ID: {selectedOrder.id}</small>
                    <small>
                      User: {selectedOrder.loginName || selectedOrder.username || selectedOrder.telegramUserId || "Unknown user"} - Qty: {selectedOrder.quantity} - Status: {selectedOrder.status}
                    </small>
                    <small>
                      Total: ${formatMoney(selectedOrder.totalVnd)} USD - Created: {formatDateTime(selectedOrder.createdAt)}
                    </small>
                  </div>
                  <textarea className="tall" readOnly value={selectedOrder.deliveredPayload ?? ""} />
                  <div className="row-actions">
                    <button disabled={busy} onClick={() => void handleDownloadOrder(selectedOrder.id)} type="button">
                      Download TXT
                    </button>
                  </div>
                </div>
              ) : (
                <div className="empty-state">Open an order to inspect and download its payload.</div>
              )}
              </section>
            </section>
          </>
        ) : null}
        {activeView === "settings" ? (
          <section className="two-col">
            <section className="panel">
              <h3>USDT TRC20</h3>
              <form className="stack" onSubmit={(event) => void handleSaveNetworkSettings(event, "usdt_trc20", trc20Form)}>
                <label>
                  Display name
                  <input value={trc20Form.displayName} onChange={(event) => setTrc20Form((current) => ({ ...current, displayName: event.target.value }))} />
                </label>
                <div className="inline-form">
                  <label className="stack">
                    Coin
                    <input value={trc20Form.coin} onChange={(event) => setTrc20Form((current) => ({ ...current, coin: event.target.value }))} />
                  </label>
                  <label className="stack">
                    Network
                    <input value={trc20Form.network} onChange={(event) => setTrc20Form((current) => ({ ...current, network: event.target.value }))} />
                  </label>
                </div>
                <label>
                  Token contract
                  <input value={trc20Form.tokenContract} onChange={(event) => setTrc20Form((current) => ({ ...current, tokenContract: event.target.value }))} />
                </label>
                <label>
                  Tron API base URL
                  <input value={trc20Form.apiBaseUrl} onChange={(event) => setTrc20Form((current) => ({ ...current, apiBaseUrl: event.target.value }))} />
                </label>
                <div className="inline-form">
                  <label className="stack">
                    Top-up TTL minutes
                    <input value={trc20Form.topupTtlMinutes} onChange={(event) => setTrc20Form((current) => ({ ...current, topupTtlMinutes: event.target.value }))} />
                  </label>
                  <label className="stack">
                    Address reuse cooldown
                    <input value={trc20Form.addressReuseCooldownMinutes} onChange={(event) => setTrc20Form((current) => ({ ...current, addressReuseCooldownMinutes: event.target.value }))} />
                  </label>
                </div>
                <div className="inline-form">
                  <label className="stack">
                    Poll interval ms
                    <input value={trc20Form.pollIntervalMs} onChange={(event) => setTrc20Form((current) => ({ ...current, pollIntervalMs: event.target.value }))} />
                  </label>
                  <label className="stack">
                    Min confirmations
                    <input value={trc20Form.minConfirmations} onChange={(event) => setTrc20Form((current) => ({ ...current, minConfirmations: event.target.value }))} />
                  </label>
                </div>
                <label className="inline-form">
                  <input checked={trc20Form.isEnabled} onChange={(event) => setTrc20Form((current) => ({ ...current, isEnabled: event.target.checked }))} type="checkbox" />
                  <span>Enable TRC20 top-up</span>
                </label>
                <label>
                  Import deposit address pool
                  <textarea className="tall" placeholder="One address per line or address|tag|label" value={trc20Form.addressesText} onChange={(event) => setTrc20Form((current) => ({ ...current, addressesText: event.target.value }))} />
                </label>
                <div className="row-actions">
                  <button disabled={busy} type="submit">Save TRC20 config</button>
                  <button className="secondary" disabled={busy} onClick={() => void handleImportDepositAddresses("usdt_trc20", trc20Form)} type="button">Import TRC20 addresses</button>
                </div>
              </form>
            </section>
            <section className="panel">
              <h3>USDT BEP20</h3>
              <form className="stack" onSubmit={(event) => void handleSaveNetworkSettings(event, "usdt_bep20", bep20Form)}>
                <label>
                  Display name
                  <input value={bep20Form.displayName} onChange={(event) => setBep20Form((current) => ({ ...current, displayName: event.target.value }))} />
                </label>
                <div className="inline-form">
                  <label className="stack">
                    Coin
                    <input value={bep20Form.coin} onChange={(event) => setBep20Form((current) => ({ ...current, coin: event.target.value }))} />
                  </label>
                  <label className="stack">
                    Network
                    <input value={bep20Form.network} onChange={(event) => setBep20Form((current) => ({ ...current, network: event.target.value }))} />
                  </label>
                </div>
                <label>
                  Token contract
                  <input value={bep20Form.tokenContract} onChange={(event) => setBep20Form((current) => ({ ...current, tokenContract: event.target.value }))} />
                </label>
                <label>
                  BSC RPC URL
                  <input value={bep20Form.rpcUrl} onChange={(event) => setBep20Form((current) => ({ ...current, rpcUrl: event.target.value }))} />
                </label>
                <div className="inline-form">
                  <label className="stack">
                    Top-up TTL minutes
                    <input value={bep20Form.topupTtlMinutes} onChange={(event) => setBep20Form((current) => ({ ...current, topupTtlMinutes: event.target.value }))} />
                  </label>
                  <label className="stack">
                    Address reuse cooldown
                    <input value={bep20Form.addressReuseCooldownMinutes} onChange={(event) => setBep20Form((current) => ({ ...current, addressReuseCooldownMinutes: event.target.value }))} />
                  </label>
                </div>
                <div className="inline-form">
                  <label className="stack">
                    Poll interval ms
                    <input value={bep20Form.pollIntervalMs} onChange={(event) => setBep20Form((current) => ({ ...current, pollIntervalMs: event.target.value }))} />
                  </label>
                  <label className="stack">
                    Min confirmations
                    <input value={bep20Form.minConfirmations} onChange={(event) => setBep20Form((current) => ({ ...current, minConfirmations: event.target.value }))} />
                  </label>
                </div>
                <label>
                  Lookback blocks
                  <input value={bep20Form.lookbackBlocks} onChange={(event) => setBep20Form((current) => ({ ...current, lookbackBlocks: event.target.value }))} />
                </label>
                <label className="inline-form">
                  <input checked={bep20Form.isEnabled} onChange={(event) => setBep20Form((current) => ({ ...current, isEnabled: event.target.checked }))} type="checkbox" />
                  <span>Enable BEP20 top-up</span>
                </label>
                <label>
                  Import deposit address pool
                  <textarea className="tall" placeholder="One address per line or address|tag|label" value={bep20Form.addressesText} onChange={(event) => setBep20Form((current) => ({ ...current, addressesText: event.target.value }))} />
                </label>
                <div className="row-actions">
                  <button disabled={busy} type="submit">Save BEP20 config</button>
                  <button className="secondary" disabled={busy} onClick={() => void handleImportDepositAddresses("usdt_bep20", bep20Form)} type="button">Import BEP20 addresses</button>
                </div>
              </form>
            </section>
            <section className="panel">
              <h3>Current payment methods</h3>
              <div className="list">
                {paymentMethods.map((method) => (
                  <div className="row row-wrap" key={method.methodCode}>
                    <div className="stacked-info">
                      <strong>{method.displayName}</strong>
                      <small>Code: {method.methodCode} - {method.isEnabled ? "Enabled" : "Disabled"}</small>
                    </div>
                  </div>
                ))}
                {paymentMethods.length === 0 ? <div className="empty-state">No payment methods loaded yet.</div> : null}
              </div>
              <div className="message">
                Use one address per line. Optional format: `address|tag|label`.
              </div>
            </section>
            <section className="panel">
              <h3>Deposit address pool</h3>
              <div className="list">
                {depositAddresses.map((item) => (
                  <div className="row row-wrap" key={item.id}>
                    <div className="stacked-info">
                      <strong>{item.address}</strong>
                      <small>
                        {item.providerCode} - {item.network} - {item.status}
                        {item.addressTag ? ` - tag ${item.addressTag}` : ""}
                      </small>
                      {item.label ? <small>{item.label}</small> : null}
                    </div>
                    <div className="row-actions">
                      {item.status === "disabled" ? (
                        <button className="secondary" disabled={busy} onClick={() => void handleUpdateDepositAddressStatus(item, "available")} type="button">
                          Enable
                        </button>
                      ) : (
                        <button className="secondary" disabled={busy} onClick={() => void handleUpdateDepositAddressStatus(item, "disabled")} type="button">
                          Disable
                        </button>
                      )}
                      <button className="danger" disabled={busy} onClick={() => void handleDeleteDepositAddress(item)} type="button">
                        Delete
                      </button>
                    </div>
                  </div>
                ))}
                {depositAddresses.length === 0 ? <div className="empty-state">No deposit addresses imported yet.</div> : null}
              </div>
            </section>
          </section>
        ) : null}
      </main>
    </div>
  );
}

function Card({ label, value }: { label: string; value: string }) {
  return <article className="card"><span>{label}</span><strong>{value}</strong></article>;
}

function formatMoney(value: string) { return formatUsdMinorUnits(value); }
function formatDateTime(value?: string | null) { return value ? new Date(value).toLocaleString("en-US") : "Never"; }
function formatUserName(user: Pick<UserItem, "firstName" | "lastName">) { return [user.firstName, user.lastName].filter(Boolean).join(" ") || "No name"; }
function renderError(error: unknown) { return error instanceof Error ? error.message : "Unknown error"; }
function humanizeTopupStatus(value: string) {
  switch (value) {
    case "pending":
      return "Pending";
    case "awaiting_confirmation":
      return "Awaiting confirmation";
    case "completed":
      return "Completed";
    case "failed":
      return "Failed";
    case "cancelled":
      return "Cancelled";
    case "expired":
      return "Expired";
    default:
      return value;
  }
}
async function copyText(value: string) {
  if (!navigator.clipboard) throw new Error("Clipboard API is not available.");
  await navigator.clipboard.writeText(value);
}

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function emptyNetworkSettingsForm(methodCode: "usdt_trc20" | "usdt_bep20"): NetworkSettingsForm {
  return {
    displayName: methodCode === "usdt_trc20" ? "USDT TRC20" : "USDT BEP20",
    isEnabled: false,
    coin: "USDT",
    network: methodCode === "usdt_trc20" ? "TRC20" : "BEP20",
    tokenContract: methodCode === "usdt_trc20" ? "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t" : "0x55d398326f99059fF775485246999027B3197955",
    apiBaseUrl: "https://api.trongrid.io",
    rpcUrl: "https://bsc-dataseed.binance.org",
    topupTtlMinutes: "15",
    addressReuseCooldownMinutes: "60",
    pollIntervalMs: "30000",
    minConfirmations: methodCode === "usdt_trc20" ? "1" : "3",
    lookbackBlocks: "2500",
    addressesText: ""
  };
}

function mapNetworkForm(
  methodCode: "usdt_trc20" | "usdt_bep20",
  method: PaymentMethod
): NetworkSettingsForm {
  const config = method.providerConfig ?? {};

  return {
    displayName: method.displayName || (methodCode === "usdt_trc20" ? "USDT TRC20" : "USDT BEP20"),
    isEnabled: method.isEnabled,
    coin: stringValue(config.coin, "USDT"),
    network: stringValue(config.network, methodCode === "usdt_trc20" ? "TRC20" : "BEP20"),
    tokenContract: stringValue(config.tokenContract, methodCode === "usdt_trc20" ? "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t" : "0x55d398326f99059fF775485246999027B3197955"),
    apiBaseUrl: stringValue(config.apiBaseUrl, "https://api.trongrid.io"),
    rpcUrl: stringValue(config.rpcUrl, "https://bsc-dataseed.binance.org"),
    topupTtlMinutes: stringValue(config.topupTtlMinutes, "15"),
    addressReuseCooldownMinutes: stringValue(config.addressReuseCooldownMinutes, "60"),
    pollIntervalMs: stringValue(config.pollIntervalMs, "30000"),
    minConfirmations: stringValue(config.minConfirmations, methodCode === "usdt_trc20" ? "1" : "3"),
    lookbackBlocks: stringValue(config.lookbackBlocks, "2500"),
    addressesText: ""
  };
}

function stringValue(value: unknown, fallback: string) {
  if (typeof value === "string" && value.length > 0) {
    return value;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  return fallback;
}
