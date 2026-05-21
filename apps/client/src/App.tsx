import { FormEvent, useEffect, useMemo, useState } from "react";
import {
  buildOrderTxtContent,
  buildOrderTxtFileName,
  formatTokenAtomicUnits,
  formatUsdMinorUnits
} from "@bot-tele/shared";
import { CLIENT_API_BASE_URL, clientApi } from "./api.js";

type Viewer = {
  id: string;
  loginName: string | null;
  email: string | null;
  displayName: string | null;
  wallet: { balanceVnd: string; balanceUsdtMicro: string };
  apiToken: string | null;
  apiTokenCreatedAt?: string | null;
  apiTokenLastUsedAt?: string | null;
};

type CatalogResponse = Awaited<ReturnType<typeof clientApi.getCatalog>>;
type ProductPlansResponse = NonNullable<Awaited<ReturnType<typeof clientApi.getPlansByProduct>>>;
type PlanDetail = NonNullable<Awaited<ReturnType<typeof clientApi.getPlan>>>;
type WalletPayload = Awaited<ReturnType<typeof clientApi.getWallet>>;
type LedgerItem = WalletPayload["recentLedger"][number];
type OrderListItem = Awaited<ReturnType<typeof clientApi.listOrders>>[number];
type OrderDetail = NonNullable<Awaited<ReturnType<typeof clientApi.getOrder>>>;
type TopupMethod = Awaited<ReturnType<typeof clientApi.getTopupMethods>>[number];
type TopupItem = Awaited<ReturnType<typeof clientApi.listTopups>>[number];
type TopupSuccessPopup = {
  topupId: string;
  creditedAmount: string;
  balanceAfter: string;
  transactionId?: string | null;
};
type PurchaseErrorPopup = {
  title: string;
  body: string;
};

type Screen = "overview" | "catalog" | "orders" | "account" | "api" | "reset-password";
type AuthMode = "login" | "register" | "forgot";
type PlanCard = {
  id: string;
  groupId: string;
  groupLabel: string;
  iconUrl?: string | null;
  name: string;
  description: string;
  price: string;
  deliveryType: string;
  availableStock: number;
};

const STANDALONE_GROUP = "standalone";
const MARKET_NAME = import.meta.env.VITE_MARKET_NAME?.trim() || "BotTele Market";
const MARKET_BADGE = buildMarketBadge(MARKET_NAME);
type ClientRoute = { screen: Screen; orderId: string | null; resetToken: string | null };

function parseClientRoute(pathname: string, search = window.location.search): ClientRoute {
  const normalizedPath = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");

  if (normalizedPath === "/catalog") {
    return { screen: "catalog", orderId: null, resetToken: null };
  }

  if (normalizedPath === "/orders") {
    return { screen: "orders", orderId: null, resetToken: null };
  }

  if (normalizedPath.startsWith("/orders/")) {
    const orderId = normalizedPath.slice("/orders/".length).trim();
    return {
      screen: "orders",
      orderId: orderId ? decodeURIComponent(orderId) : null,
      resetToken: null
    };
  }

  if (normalizedPath === "/account") {
    return { screen: "account", orderId: null, resetToken: null };
  }

  if (normalizedPath === "/api") {
    return { screen: "api", orderId: null, resetToken: null };
  }

  if (normalizedPath === "/reset-password") {
    return {
      screen: "reset-password",
      orderId: null,
      resetToken: new URLSearchParams(search).get("token")
    };
  }

  return { screen: "overview", orderId: null, resetToken: null };
}

function buildClientPath(screen: Screen, orderId?: string | null) {
  if (screen === "catalog") {
    return "/catalog";
  }

  if (screen === "orders") {
    return orderId ? `/orders/${encodeURIComponent(orderId)}` : "/orders";
  }

  if (screen === "account") {
    return "/account";
  }

  if (screen === "api") {
    return "/api";
  }

  if (screen === "reset-password") {
    return "/reset-password";
  }

  return "/";
}

export default function App() {
  const [screen, setScreen] = useState<Screen>(() => parseClientRoute(window.location.pathname).screen);
  const [authMode, setAuthMode] = useState<AuthMode>("register");
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [walletData, setWalletData] = useState<WalletPayload | null>(null);
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [productPlans, setProductPlans] = useState<ProductPlansResponse | null>(null);
  const [selectedGroupId, setSelectedGroupId] = useState<string>(STANDALONE_GROUP);
  const [selectedPlan, setSelectedPlan] = useState<PlanDetail | null>(null);
  const [orders, setOrders] = useState<OrderListItem[]>([]);
  const [selectedOrder, setSelectedOrder] = useState<OrderDetail | null>(null);
  const [orderRouteId, setOrderRouteId] = useState<string | null>(() => parseClientRoute(window.location.pathname).orderId);
  const [resetToken, setResetToken] = useState<string | null>(() => parseClientRoute(window.location.pathname).resetToken);
  const [orderSearchInput, setOrderSearchInput] = useState("");
  const [orderQuery, setOrderQuery] = useState("");
  const [topupMethods, setTopupMethods] = useState<TopupMethod[]>([]);
  const [topups, setTopups] = useState<TopupItem[]>([]);
  const [activeTopup, setActiveTopup] = useState<TopupItem | null>(null);
  const [topupSuccessPopup, setTopupSuccessPopup] = useState<TopupSuccessPopup | null>(null);
  const [purchaseErrorPopup, setPurchaseErrorPopup] = useState<PurchaseErrorPopup | null>(null);
  const [topupAmountInput, setTopupAmountInput] = useState("1.000");
  const [quantity, setQuantity] = useState("1");
  const [couponCode, setCouponCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [authForm, setAuthForm] = useState({
    loginName: "",
    email: "",
    password: "",
    displayName: ""
  });
  const [forgotEmail, setForgotEmail] = useState("");
  const [emailForm, setEmailForm] = useState("");
  const [emailPopupError, setEmailPopupError] = useState("");
  const [changePasswordForm, setChangePasswordForm] = useState({
    currentPassword: "",
    newPassword: "",
    confirmPassword: ""
  });
  const [resetPasswordForm, setResetPasswordForm] = useState({
    password: "",
    confirmPassword: ""
  });

  useEffect(() => {
    void bootstrap();
  }, []);

  useEffect(() => {
    document.title = MARKET_NAME;
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      const route = parseClientRoute(window.location.pathname);
      setScreen(route.screen);
      setOrderRouteId(route.orderId);
      setResetToken(route.resetToken);

      if (route.screen !== "orders" || !route.orderId) {
        setSelectedOrder(null);
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    setEmailForm(viewer?.email ?? "");
  }, [viewer?.email]);

  useEffect(() => {
    if (!catalog) {
      return;
    }

    if (selectedGroupId === STANDALONE_GROUP) {
      setProductPlans(null);
      return;
    }

    void loadProductGroup(selectedGroupId);
  }, [catalog, selectedGroupId]);

  useEffect(() => {
    if (!viewer || !activeTopup || !isTopupPending(activeTopup.status)) {
      return;
    }

    const interval = setInterval(() => {
      void refreshActiveTopup(activeTopup);
    }, 8000);

    return () => clearInterval(interval);
  }, [viewer?.id, activeTopup?.id, activeTopup?.status]);

  useEffect(() => {
    if (!viewer || screen !== "orders") {
      return;
    }

    if (!orderRouteId) {
      setSelectedOrder(null);
      return;
    }

    if (selectedOrder?.id === orderRouteId) {
      return;
    }

    void loadOrderDetail(orderRouteId);
  }, [viewer?.id, screen, orderRouteId, selectedOrder?.id]);

  const activeGroupLabel = useMemo(() => {
    if (!catalog) {
      return "Store";
    }

    if (selectedGroupId === STANDALONE_GROUP) {
      return "Standalone collection";
    }

    return (
      catalog.products.find((product) => product.id === selectedGroupId)?.name ??
      productPlans?.product.name ??
      "Store"
    );
  }, [catalog, productPlans, selectedGroupId]);

  const activeGroupIconUrl = useMemo(() => {
    if (!catalog || selectedGroupId === STANDALONE_GROUP) {
      return null;
    }

    return (
      catalog.products.find((product) => product.id === selectedGroupId)?.iconUrl ??
      productPlans?.product.iconUrl ??
      null
    );
  }, [catalog, productPlans, selectedGroupId]);

  const activeGroupDescription = useMemo(() => {
    if (!catalog) {
      return "Browse visible plans and open one to inspect delivery, pricing, and purchase options.";
    }

    if (selectedGroupId === STANDALONE_GROUP) {
      return "Independent plans that can be purchased directly without belonging to a collection.";
    }

    return (
      catalog.products.find((product) => product.id === selectedGroupId)?.description?.trim() ||
      productPlans?.product.description?.trim() ||
      "Browse visible plans and open one to inspect delivery, pricing, and purchase options."
    );
  }, [catalog, productPlans, selectedGroupId]);

  const currentPlanCards = useMemo<PlanCard[]>(() => {
    if (!catalog) {
      return [];
    }

    if (selectedGroupId === STANDALONE_GROUP) {
      return catalog.standalonePlans.map((plan) => ({
        id: plan.id,
        groupId: STANDALONE_GROUP,
        groupLabel: "Standalone",
        iconUrl: plan.iconUrl,
        name: plan.name,
        description: plan.description?.trim() ?? "",
        price: plan.defaultPriceVnd,
        deliveryType: plan.deliveryType,
        availableStock: plan.availableStock
      }));
    }

    return (productPlans?.plans ?? []).map((plan) => ({
      id: plan.id,
      groupId: selectedGroupId,
      groupLabel: productPlans?.product.name ?? "Collection",
      iconUrl: plan.iconUrl,
      name: plan.name,
      description: plan.description?.trim() ?? "",
      price: plan.defaultPriceVnd,
      deliveryType: plan.deliveryType,
      availableStock: plan.availableStock
    }));
  }, [catalog, productPlans, selectedGroupId]);

  const featuredPlans = useMemo<PlanCard[]>(() => {
    const standalone = (catalog?.standalonePlans ?? []).slice(0, 2).map((plan) => ({
      id: plan.id,
      groupId: STANDALONE_GROUP,
      groupLabel: "Standalone",
      iconUrl: plan.iconUrl,
      name: plan.name,
      description: plan.description?.trim() ?? "",
      price: plan.defaultPriceVnd,
      deliveryType: plan.deliveryType,
      availableStock: plan.availableStock
    }));
    const collection = currentPlanCards.slice(0, Math.max(0, 4 - standalone.length));
    return [...standalone, ...collection];
  }, [catalog, currentPlanCards]);

  const recentLedger = walletData?.recentLedger ?? [];
  const walletBalance = walletData?.wallet.balanceVnd ?? viewer?.wallet.balanceVnd ?? "0";
  const supportContact = catalog?.supportContact?.trim() || null;
  const apiProductIdExample =
    selectedGroupId !== STANDALONE_GROUP
      ? selectedGroupId
      : catalog?.products[0]?.id ?? "PRODUCT_ID";
  const apiPlanIdExample = selectedPlan?.id ?? currentPlanCards[0]?.id ?? "PLAN_ID";
  const selectedPlanQuantity = normalizePurchaseQuantity(quantity);
  const selectedPlanTotalPrice = selectedPlan
    ? calculatePlanTotalMinorUnits(selectedPlan, selectedPlanQuantity)
    : "0";

  function navigateToScreen(nextScreen: Screen) {
    const nextPath = buildClientPath(nextScreen);

    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }

    setScreen(nextScreen);
    setOrderRouteId(null);
    setResetToken(nextScreen === "reset-password" ? resetToken : null);

    if (nextScreen !== "orders") {
      setSelectedOrder(null);
    }
  }

  function navigateToOrder(orderId: string) {
    const nextPath = buildClientPath("orders", orderId);

    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, "", nextPath);
    }

    if (selectedOrder?.id !== orderId) {
      setSelectedOrder(null);
    }

    setScreen("orders");
    setOrderRouteId(orderId);
    setResetToken(null);
  }

  async function bootstrap() {
    setBusy(true);

    try {
      const [me, catalogData] = await Promise.all([clientApi.getMe(), clientApi.getCatalog()]);
      setCatalog(catalogData);
      setSelectedGroupId(catalogData.products[0]?.id ?? STANDALONE_GROUP);

      if (me) {
        setViewer(me);
        const [wallet, orderList, methods, topupList] = await Promise.all([
          clientApi.getWallet(),
          clientApi.listOrders({ q: orderQuery }),
          clientApi.getTopupMethods(),
          clientApi.listTopups()
        ]);
        setWalletData(wallet);
        setOrders(orderList);
        setTopupMethods(methods.filter((item) => item.isEnabled));
        setTopups(topupList);
        setActiveTopup(findOpenTopup(topupList));
      }
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function loadProductGroup(productId: string) {
    try {
      const response = await clientApi.getPlansByProduct(productId);
      setProductPlans(response);
    } catch (error) {
      setMessage(renderError(error));
    }
  }

  async function loadPlan(planId: string) {
    try {
      setSelectedPlan(await clientApi.getPlan(planId));
    } catch (error) {
      setMessage(renderError(error));
    }
  }

  async function refreshPrivateData() {
    const [me, wallet, orderList, methods, topupList] = await Promise.all([
      clientApi.getMe(),
      clientApi.getWallet(),
      clientApi.listOrders({ q: orderQuery }),
      clientApi.getTopupMethods(),
      clientApi.listTopups()
    ]);

    setViewer(me);
    setWalletData(wallet);
    setOrders(orderList);
    setTopupMethods(methods.filter((item) => item.isEnabled));
    setTopups(topupList);
    setActiveTopup(findOpenTopup(topupList));
    return wallet;
  }

  async function handleAuthSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);

    try {
      if (authMode === "forgot") {
        await clientApi.forgotPassword({
          email: forgotEmail
        });
        setMessage("If that email exists, a reset link has been sent.");
        setAuthMode("login");
        return;
      }

      const result =
        authMode === "register"
          ? await clientApi.register(authForm)
          : await clientApi.login({
              loginName: authForm.loginName,
              password: authForm.password
            });

      setViewer(result);
      const [wallet, orderList, methods, topupList] = await Promise.all([
        clientApi.getWallet(),
        clientApi.listOrders({ q: orderQuery }),
        clientApi.getTopupMethods(),
        clientApi.listTopups()
      ]);
      setWalletData(wallet);
      setOrders(orderList);
      setTopupMethods(methods.filter((item) => item.isEnabled));
      setTopups(topupList);
      setActiveTopup(findOpenTopup(topupList));
      navigateToScreen("overview");
      setMessage("");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailUpdate(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setEmailPopupError("");

    try {
      const updated = await clientApi.updateEmail({
        email: emailForm
      });
      setViewer(updated);
      setMessage("Email saved.");
    } catch (error) {
      const nextError = renderError(error);
      setEmailPopupError(nextError);
      setMessage(nextError);
    } finally {
      setBusy(false);
    }
  }

  async function handleChangePassword(event: FormEvent) {
    event.preventDefault();

    if (changePasswordForm.newPassword !== changePasswordForm.confirmPassword) {
      setMessage("New password confirmation does not match.");
      return;
    }

    setBusy(true);

    try {
      await clientApi.changePassword({
        currentPassword: changePasswordForm.currentPassword,
        newPassword: changePasswordForm.newPassword
      });
      setChangePasswordForm({
        currentPassword: "",
        newPassword: "",
        confirmPassword: ""
      });
      setMessage("Password updated.");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(event: FormEvent) {
    event.preventDefault();

    if (!resetToken) {
      setMessage("Reset token is missing.");
      return;
    }

    if (resetPasswordForm.password !== resetPasswordForm.confirmPassword) {
      setMessage("Password confirmation does not match.");
      return;
    }

    setBusy(true);

    try {
      await clientApi.resetPassword({
        token: resetToken,
        password: resetPasswordForm.password
      });
      setResetPasswordForm({
        password: "",
        confirmPassword: ""
      });
      window.history.replaceState({}, "", buildClientPath("overview"));
      setScreen("overview");
      setResetToken(null);
      setAuthMode("login");
      setMessage("Password reset complete. You can sign in now.");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);

    try {
      await clientApi.logout();
      setViewer(null);
      setWalletData(null);
      setOrders([]);
      setSelectedOrder(null);
      setTopupMethods([]);
      setTopups([]);
      setActiveTopup(null);
      navigateToScreen("overview");
      setMessage("");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleBuyPlan() {
    if (!viewer || !selectedPlan) {
      setMessage("Sign in and choose a plan first.");
      return;
    }

    setBusy(true);
    setPurchaseErrorPopup(null);

    try {
      const normalizedQuantity = Math.max(1, Number(quantity) || 1);
      const result = await clientApi.createOrder({
        planId: selectedPlan.id,
        quantity: normalizedQuantity,
        couponCode: couponCode.trim() || undefined
      });

      const createdOrder = {
        id: result.orderId,
        status: "completed",
        totalVnd: result.totalVnd,
        quantity: normalizedQuantity,
        planName: result.planName,
        createdAt: new Date().toISOString(),
        deliveredPayload: result.deliveredPayload
      };
      setSelectedOrder(createdOrder);
      setCouponCode("");
      setQuantity("1");
      await refreshPrivateData();
      navigateToOrder(result.orderId);
      setMessage("Order completed.");
    } catch (error) {
      const errorCode = renderError(error);

      if (errorCode === "INSUFFICIENT_BALANCE") {
        setPurchaseErrorPopup({
          title: "Not enough balance",
          body: "Your wallet balance is not enough for this purchase. Top up first or lower the quantity."
        });
      } else if (errorCode === "OUT_OF_STOCK") {
        setPurchaseErrorPopup({
          title: "Not enough stock",
          body: "The requested quantity is not available right now. Try a smaller quantity or choose another plan."
        });
      } else {
        setMessage(errorCode);
      }
    } finally {
      setBusy(false);
    }
  }

  async function loadOrderDetail(orderId: string) {
    try {
      setSelectedOrder(await clientApi.getOrder(orderId));
    } catch (error) {
      setMessage(renderError(error));
    }
  }

  async function handleOpenOrder(orderId: string) {
    navigateToOrder(orderId);
  }

  async function handleOrderSearchSubmit(event: FormEvent) {
    event.preventDefault();
    const nextQuery = orderSearchInput.trim();
    setOrderQuery(nextQuery);
    setBusy(true);

    try {
      const orderList = await clientApi.listOrders({ q: nextQuery });
      setOrders(orderList);
      setSelectedOrder(null);
      setOrderRouteId(null);
      if (window.location.pathname !== buildClientPath("orders")) {
        window.history.pushState({}, "", buildClientPath("orders"));
      }
      setScreen("orders");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleDownloadOrder(orderId: string) {
    try {
      const order =
        selectedOrder?.id === orderId ? selectedOrder : await clientApi.getOrder(orderId);

      if (selectedOrder?.id !== orderId) {
        setSelectedOrder(order);
      }

      downloadTextFile(
        buildOrderTxtFileName(order.id),
        buildOrderTxtContent({
          fileName: buildOrderTxtFileName(order.id),
          deliveredPayload: order.deliveredPayload
        } as Parameters<typeof buildOrderTxtContent>[0])
      );
      setMessage(`Downloaded order ${order.id}.`);
    } catch (error) {
      setMessage(renderError(error));
    }
  }

  async function handleOpenPlan(planId: string, groupId: string) {
    setSelectedPlan(null);
    setSelectedGroupId(groupId);
    navigateToScreen("catalog");
    await loadPlan(planId);
  }

  async function handleCreateTopup(methodCode: string, amountOverride?: string) {
    const amountUsd = (amountOverride ?? topupAmountInput).trim();

    if (!amountUsd) {
      setMessage("Enter a top-up amount first.");
      return;
    }

    setBusy(true);

    try {
      const topup = await clientApi.createTopup({
        amountUsd,
        paymentMethodCode: methodCode
      });
      setTopupAmountInput(amountUsd);
      setTopups((current) => upsertTopup(current, topup));
      setActiveTopup(topup);
      navigateToScreen("account");
      setMessage(topup.reused ? "Reused your active top-up request." : "Top-up request created.");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function refreshActiveTopup(targetTopup = activeTopup) {
    if (!targetTopup) {
      return;
    }

    try {
      const latest = await clientApi.getTopup(targetTopup.id);
      setTopups((current) => upsertTopup(current, latest));
      setActiveTopup(isTopupPending(latest.status) ? latest : null);

      if (latest.status === "completed" && targetTopup.status !== "completed") {
        const wallet = await refreshPrivateData();
        setTopupSuccessPopup({
          topupId: latest.id,
          creditedAmount: latest.expectedWalletCreditVnd,
          balanceAfter: wallet.wallet.balanceVnd,
          transactionId: latest.transactionId
        });
        setMessage("Top-up completed and wallet balance updated.");
      } else if (isTerminalTopupStatus(latest.status)) {
        setMessage(`Top-up ended with status: ${humanizeTopupStatus(latest.status)}.`);
      }
    } catch (error) {
      setMessage(renderError(error));
    }
  }

  async function handleRegenerateToken() {
    setBusy(true);

    try {
      const result = await clientApi.regenerateApiToken();
      await copyText(result.apiToken);
      await refreshPrivateData();
      setMessage("New API token generated and copied.");
    } catch (error) {
      setMessage(renderError(error));
    } finally {
      setBusy(false);
    }
  }

  async function handleCopyToken() {
    if (!viewer?.apiToken) {
      setMessage("No API token found.");
      return;
    }

    try {
      await copyText(viewer.apiToken);
      setMessage("API token copied.");
    } catch (error) {
      setMessage(renderError(error));
    }
  }

  if (!viewer) {
    return (
      <div className="client-shell">
        <div className="market-chrome">
          <div className="utility-bar">
              <div className="utility-brand">
                <span className="brand-mark">{MARKET_BADGE}</span>
                <div>
                  <strong>{MARKET_NAME}</strong>
                  <small>Wallet storefront for stock-based digital goods</small>
                </div>
              </div>

            <div className="utility-pills">
              <span className="utility-pill">Vietnamese / English</span>
              <span className="utility-pill">USD wallet</span>
              <span className="utility-pill">API-ready plan IDs</span>
            </div>
          </div>

          <div className="landing-layout">
            <section className="hero-panel">
              <p className="eyebrow">Digital storefront</p>
              <h1>Buy plans fast, keep every plan ID visible, automate later by API.</h1>
              <p className="hero-copy">
                The visual direction here now follows a cleaner ecommerce layout: dark utility
                header, brighter product cards, tighter condensed typography, and clearer purchase
                hierarchy for wallet-based digital delivery.
              </p>

              <div className="metric-strip">
                <MetricCard label="Collections" value={String(catalog?.products.length ?? 0)} />
                <MetricCard
                  label="Standalone plans"
                  value={String(catalog?.standalonePlans.length ?? 0)}
                />
                <MetricCard label="Session model" value="Wallet first" />
              </div>

              <div className="feature-grid">
                  {catalog?.products.slice(0, 3).map((product) => (
                  <article className="feature-card" key={product.id}>
                    <span className="eyebrow muted">Collection</span>
                    <strong>{renderProductTitle(product.iconUrl, product.name)}</strong>
                    <p>{summarizeText(product.description?.trim() ?? "", `${product.plansCount} plans ready to buy.`)}</p>
                  </article>
                ))}

                {(catalog?.standalonePlans ?? []).slice(0, 2).map((plan) => (
                  <article className="feature-card accent" key={plan.id}>
                    <span className="eyebrow muted">Plan ID {plan.id}</span>
                    <strong className="plan-title-text">{renderPlanTitle(plan.iconUrl, plan.name)}</strong>
                    <p>{summarizeText(plan.description?.trim() ?? "", `$${formatMoney(plan.defaultPriceVnd)} USD`)}</p>
                  </article>
                ))}
              </div>
            </section>

            <section className="auth-panel">
              <div className="auth-header">
                <p className="eyebrow">Client access</p>
                <h2>
                  {screen === "reset-password"
                    ? "Reset your password"
                    : authMode === "register"
                      ? "Create your buyer account"
                      : authMode === "forgot"
                        ? "Recover your password"
                        : "Welcome back"}
                </h2>
                <p>
                  {screen === "reset-password"
                    ? "Set a new password for your storefront account."
                    : "Wallet top-up is still controlled by admin for now. Once funded, you can buy directly from this storefront."}
                </p>
              </div>

              {screen !== "reset-password" ? (
                <div className="mode-switch">
                  <button
                    className={authMode === "register" ? "tab active" : "tab"}
                    onClick={() => setAuthMode("register")}
                    type="button"
                  >
                    Register
                  </button>
                  <button
                    className={authMode === "login" ? "tab active" : "tab"}
                    onClick={() => setAuthMode("login")}
                    type="button"
                  >
                    Login
                  </button>
                  <button
                    className={authMode === "forgot" ? "tab active" : "tab"}
                    onClick={() => setAuthMode("forgot")}
                    type="button"
                  >
                    Forgot
                  </button>
                </div>
              ) : null}

              {screen === "reset-password" ? (
                <form className="stack" onSubmit={handleResetPassword}>
                  <label>
                    New password
                    <input
                      type="password"
                      placeholder="At least 6 characters"
                      value={resetPasswordForm.password}
                      onChange={(event) =>
                        setResetPasswordForm((current) => ({ ...current, password: event.target.value }))
                      }
                    />
                  </label>
                  <label>
                    Confirm new password
                    <input
                      type="password"
                      placeholder="Repeat your new password"
                      value={resetPasswordForm.confirmPassword}
                      onChange={(event) =>
                        setResetPasswordForm((current) => ({
                          ...current,
                          confirmPassword: event.target.value
                        }))
                      }
                    />
                  </label>
                  <button disabled={busy || !resetToken} type="submit">
                    Save new password
                  </button>
                </form>
              ) : (
                <form className="stack" onSubmit={handleAuthSubmit}>
                  {authMode !== "forgot" ? (
                    <label>
                      Login name
                      <input
                        placeholder="yourname"
                        value={authForm.loginName}
                        onChange={(event) =>
                          setAuthForm((current) => ({ ...current, loginName: event.target.value }))
                        }
                      />
                    </label>
                  ) : null}

                  {authMode === "register" ? (
                    <>
                      <label>
                        Email
                        <input
                          placeholder="you@example.com"
                          type="email"
                          value={authForm.email}
                          onChange={(event) =>
                            setAuthForm((current) => ({ ...current, email: event.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Display name
                        <input
                          placeholder="Optional storefront name"
                          value={authForm.displayName}
                          onChange={(event) =>
                            setAuthForm((current) => ({ ...current, displayName: event.target.value }))
                          }
                        />
                      </label>
                    </>
                  ) : null}

                  {authMode === "forgot" ? (
                    <label>
                      Email
                      <input
                        placeholder="you@example.com"
                        type="email"
                        value={forgotEmail}
                        onChange={(event) => setForgotEmail(event.target.value)}
                      />
                    </label>
                  ) : (
                    <label>
                      Password
                      <input
                        type="password"
                        placeholder="At least 6 characters"
                        value={authForm.password}
                        onChange={(event) =>
                          setAuthForm((current) => ({ ...current, password: event.target.value }))
                        }
                      />
                    </label>
                  )}

                  <button disabled={busy} type="submit">
                    {authMode === "register"
                      ? "Create account"
                      : authMode === "forgot"
                        ? "Send reset link"
                        : "Sign in"}
                  </button>
                </form>
              )}

              <div className="support-note">
                <span className="dot" />
                <p>
                  {screen === "reset-password"
                    ? "Reset links are sent to the email address stored on your account."
                    : "After login, every plan card shows a visible plan ID for API purchases."}
                  {supportContact ? ` Contact ${supportContact} if you need help.` : ""}
                </p>
              </div>

              {message ? <div className="message">{message}</div> : null}
            </section>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="client-shell">
      <div className="market-chrome">
        <div className="utility-bar">
            <div className="utility-brand">
              <span className="brand-mark">{MARKET_BADGE}</span>
              <div>
                <strong>{MARKET_NAME}</strong>
                <small>Client storefront</small>
              </div>
            </div>
          <div className="utility-pills">
            <span className="utility-pill">Balance ${formatMoney(walletBalance)}</span>
            <span className="utility-pill">Orders {orders.length}</span>
            <span className="utility-pill">API token {viewer.apiToken ? "ready" : "missing"}</span>
          </div>
        </div>

        {!viewer.email ? (
          <div aria-modal="true" className="success-popup-overlay" role="dialog">
            <div className="success-popup-card email-popup-card">
              <span className="eyebrow">Email required</span>
              <h2>Add your email to secure this account</h2>
              <p className="plan-copy compact">
                This account does not have an email yet. Add one now so password reset and account
                recovery work correctly.
              </p>
              <form className="stack" onSubmit={handleEmailUpdate}>
                <label>
                  Email
                  <input
                    placeholder="you@example.com"
                    type="email"
                    value={emailForm}
                    onChange={(event) => setEmailForm(event.target.value)}
                  />
                </label>
                {emailPopupError ? <div className="message">{emailPopupError}</div> : null}
                <div className="action-row">
                  <button disabled={busy} type="submit">
                    Save email
                  </button>
                  <button className="secondary" onClick={() => void handleLogout()} type="button">
                    Logout
                  </button>
                </div>
              </form>
            </div>
          </div>
        ) : null}

        <div className="storefront-shell">
          <header className="store-header">
            <div>
              <p className="eyebrow">Client workspace</p>
              <h1>{viewer.displayName || viewer.loginName}</h1>
              <p className="hero-copy compact">
                Browse plans, copy plan IDs, and use the same IDs later with your API token.
              </p>
            </div>

            <div className="header-side">
              <div className="balance-panel">
                <span>Wallet balance</span>
                <strong>${formatMoney(walletBalance)} USD</strong>
              </div>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => void handleLogout()}
                type="button"
              >
                Logout
              </button>
            </div>
          </header>

          <nav className="nav-row">
            {(["overview", "catalog", "orders", "account", "api"] as Screen[]).map((item) => (
              <button
                className={screen === item ? "nav-chip active" : "nav-chip"}
                key={item}
                onClick={() => navigateToScreen(item)}
                type="button"
              >
                {toLabel(item)}
              </button>
            ))}
          </nav>

          {supportContact ? (
            <div className="support-note support-note-inline">
              <span className="dot" />
              <p>Need help? Contact {supportContact} for support.</p>
            </div>
          ) : null}

          {message ? <div className="message inline">{message}</div> : null}

          {topupSuccessPopup ? (
            <div
              aria-modal="true"
              className="success-popup-overlay"
              role="dialog"
            >
              <div className="success-popup-card">
                <span className="eyebrow">Top-up completed</span>
                <h2>Wallet credited successfully</h2>
                <div className="success-popup-amount">
                  +${formatMoney(topupSuccessPopup.creditedAmount)} USD
                </div>
                <p className="plan-copy compact">
                  Request #{topupSuccessPopup.topupId} has been completed. Your new wallet
                  balance is ${formatMoney(topupSuccessPopup.balanceAfter)} USD.
                </p>
                {topupSuccessPopup.transactionId ? (
                  <div className="code-panel">
                    <span className="eyebrow muted">Transaction</span>
                    <code>{topupSuccessPopup.transactionId}</code>
                  </div>
                ) : null}
                <div className="action-row">
                  <button onClick={() => setTopupSuccessPopup(null)} type="button">
                    OK
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {purchaseErrorPopup ? (
            <div
              aria-modal="true"
              className="success-popup-overlay"
              role="dialog"
            >
              <div className="success-popup-card error-popup-card">
                <span className="eyebrow">Purchase failed</span>
                <h2>{purchaseErrorPopup.title}</h2>
                <p className="plan-copy compact">{purchaseErrorPopup.body}</p>
                <div className="action-row">
                  <button onClick={() => setPurchaseErrorPopup(null)} type="button">
                    OK
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {selectedPlan && screen === "catalog" ? (
            <div
              aria-modal="true"
              className="success-popup-overlay"
              role="dialog"
            >
              <div className="success-popup-card plan-popup-card">
                <div className="section-head tight">
                  <div>
                    <p className="eyebrow">Plan detail</p>
                    <h3>{renderPlanTitle(selectedPlan.iconUrl, selectedPlan.name)}</h3>
                  </div>
                  <button
                    className="secondary"
                    onClick={() => setSelectedPlan(null)}
                    type="button"
                  >
                    Close
                  </button>
                </div>

                <div className="chip-row">
                  <span className="chip">Plan ID {selectedPlan.id}</span>
                  {selectedPlan.productName ? (
                    <span className="chip subtle">{selectedPlan.productName}</span>
                  ) : null}
                </div>

                <p className="plan-copy">
                  {selectedPlan.description?.trim() || "No description yet."}
                </p>

                <div className="detail-stack plan-popup-details">
                  <Detail label="Price" value={`$${formatMoney(selectedPlan.defaultPriceVnd)} USD`} />
                  <Detail label="Delivery" value={humanizeDelivery(selectedPlan.deliveryType)} />
                  <Detail label="Stock" value={String(selectedPlan.availableStock)} />
                  <Detail
                    label="Total price"
                    value={`$${formatMoney(selectedPlanTotalPrice)} USD`}
                  />
                </div>

                {selectedPlan.quantityPrices.length > 0 ? (
                  <div className="tier-box">
                    <span className="eyebrow muted">Volume pricing</span>
                    <div className="tier-list">
                      {selectedPlan.quantityPrices.map((tier) => (
                        <div className="tier-row" key={tier.minQuantity}>
                          <span>{tier.minQuantity}+ units</span>
                          <strong>${formatMoney(tier.unitPriceVnd)} each</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                <label>
                  Quantity
                  <input value={quantity} onChange={(event) => setQuantity(event.target.value)} />
                </label>

                <label>
                  Coupon code
                  <input value={couponCode} onChange={(event) => setCouponCode(event.target.value)} />
                </label>

                <div className="action-row">
                  <button disabled={busy} onClick={() => void handleBuyPlan()} type="button">
                    Buy now
                  </button>
                </div>

                <div className="code-panel">
                  <span className="eyebrow muted">API example</span>
                  <code>{buildApiOrderExample(selectedPlan.id)}</code>
                </div>
              </div>
            </div>
          ) : null}

            {screen === "overview" ? (
              <>
                <section className="stat-grid">
                  <MetricCard label="Wallet balance" value={`$${formatMoney(walletBalance)}`} />
                  <MetricCard label="Orders placed" value={String(orders.length)} />
                  <MetricCard label="Recent ledger lines" value={String(recentLedger.length)} />
                </section>

              <section className="overview-grid">
                <section className="panel storefront-panel">
                  <div className="section-head">
                    <div>
                      <p className="eyebrow">Featured plans</p>
                      <h3>Fast entry points into the catalog</h3>
                    </div>
                    <button className="secondary" onClick={() => navigateToScreen("catalog")} type="button">
                      See full store
                    </button>
                  </div>

                  <div className="plan-grid compact-grid">
                    {featuredPlans.map((plan) => (
                      <article className="plan-card" key={`${plan.groupId}-${plan.id}`}>
                        <div className="card-top">
                          <span className="chip">Plan ID {plan.id}</span>
                        <span className="chip subtle">{plan.groupLabel}</span>
                      </div>
                          <h4>{renderPlanTitle(plan.iconUrl, plan.name)}</h4>
                      <p>
                          {summarizeText(
                            plan.description,
                            `${humanizeDelivery(plan.deliveryType)} delivery with ${plan.availableStock} stock left.`
                          )}
                      </p>
                        <div className="plan-card-footer">
                          <strong>${formatMoney(plan.price)} USD</strong>
                          <div className="action-row compact">
                            <button className="secondary" type="button">
                              Stock {plan.availableStock}
                            </button>
                            <button onClick={() => void handleOpenPlan(plan.id, plan.groupId)} type="button">
                              Buy
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}

                    {featuredPlans.length === 0 ? (
                      <div className="empty-state">No featured plans are visible yet.</div>
                    ) : null}
                  </div>
                </section>

                <section className="panel storefront-panel">
                  <div className="section-head">
                    <div>
                      <p className="eyebrow">Recent activity</p>
                      <h3>Orders and wallet movement</h3>
                    </div>
                  </div>

                  <div className="timeline">
                    {orders.slice(0, 4).map((order) => (
                      <button
                        className="timeline-row"
                        key={order.id}
                        onClick={() => void handleOpenOrder(order.id)}
                        type="button"
                      >
                        <div>
                          <strong>{order.planName}</strong>
                          <small>{new Date(order.createdAt).toLocaleString("en-US")}</small>
                        </div>
                        <span>${formatMoney(order.totalVnd)}</span>
                      </button>
                    ))}

                    {orders.length === 0
                      ? recentLedger.slice(0, 4).map((item) => (
                          <div className="timeline-row static" key={item.id}>
                            <div>
                              <strong>{humanizeLedgerType(item.ledgerType)}</strong>
                              <small>{new Date(item.createdAt).toLocaleString("en-US")}</small>
                            </div>
                            <span>{formatSignedMoney(item.amount)}</span>
                          </div>
                        ))
                      : null}

                    {orders.length === 0 && recentLedger.length === 0 ? (
                      <div className="empty-state">No activity yet.</div>
                    ) : null}
                  </div>
                </section>
              </section>

                <section className="hero-banner">
                  <div className="hero-banner-copy">
                    <p className="eyebrow">Ready to buy</p>
                    <h2>Pick a plan, copy its ID, and purchase from the same storefront.</h2>
                    <p className="hero-copy compact">
                      This flow is optimized for digital delivery: one wallet, one catalog, one set
                      of plan IDs for both manual purchases and API automation.
                    </p>
                    <div className="action-row">
                      <button onClick={() => navigateToScreen("catalog")} type="button">
                        Browse store
                      </button>
                      <button className="secondary" onClick={() => navigateToScreen("account")} type="button">
                        Open account
                      </button>
                    </div>
                  </div>

                  <div className="hero-banner-side">
                    <div className="hero-note">
                      <span className="eyebrow muted">API ready</span>
                      <strong>{viewer.apiToken ? "Token available" : "Token missing"}</strong>
                      <p>Use the account tab to copy or regenerate your token.</p>
                    </div>
                    <div className="hero-note">
                      <span className="eyebrow muted">Latest order count</span>
                      <strong>{orders.length}</strong>
                      <p>Recent purchases stay visible with payload lookup in the orders tab.</p>
                    </div>
                  </div>
                </section>
              </>
            ) : null}

          {screen === "catalog" ? (
          <section className="catalog-board">
            <aside className="panel storefront-panel sidebar-panel">
              <div className="section-head tight">
                <div>
                  <p className="eyebrow">Collections</p>
                  <h3>Browse by group</h3>
                </div>
              </div>

              <div className="group-list">
                <button
                  className={selectedGroupId === STANDALONE_GROUP ? "group-button active" : "group-button"}
                  onClick={() => {
                    setSelectedPlan(null);
                    setSelectedGroupId(STANDALONE_GROUP);
                  }}
                  type="button"
                >
                  Standalone
                </button>
                {(catalog?.products ?? []).map((product) => (
                  <button
                    className={selectedGroupId === product.id ? "group-button active" : "group-button"}
                    key={product.id}
                    onClick={() => {
                      setSelectedPlan(null);
                      setSelectedGroupId(product.id);
                    }}
                    type="button"
                  >
                    <span className="group-button-body">
                      <span className="group-button-title">
                        {renderProductTitle(product.iconUrl, product.name)}
                      </span>
                      <small className="group-button-meta">{product.plansCount} plans</small>
                    </span>
                  </button>
                ))}
              </div>
            </aside>

            <section className="panel storefront-panel">
                <div className="section-head">
                  <div>
                    <p className="eyebrow">Current collection</p>
                    <h3>{renderProductTitle(activeGroupIconUrl, activeGroupLabel)}</h3>
                    <p className="catalog-warning">
                      All types of mail. First login warranty. Warranty expires after logging in. Within 7 days.
                    </p>
                    <p className="muted-note">{summarizeText(activeGroupDescription, "Visible plans in this collection are ready to open and purchase.")}</p>
                  </div>
                  <small>{currentPlanCards.length} plans visible</small>
                </div>

              <div className="plan-grid catalog-plan-grid">
                {currentPlanCards.map((plan) => (
                  <article
                    className={selectedPlan?.id === plan.id ? "plan-card selected" : "plan-card"}
                    key={plan.id}
                  >
                    <div className="card-top">
                      <span className="chip">Plan ID {plan.id}</span>
                        <span className="chip subtle">{humanizeDelivery(plan.deliveryType)}</span>
                      </div>
                        <h4>{renderPlanTitle(plan.iconUrl, plan.name)}</h4>
                      <p>{summarizeText(plan.description, `${plan.availableStock} stock remaining in ${plan.groupLabel}.`)}</p>
                    <div className="plan-card-footer">
                      <strong>${formatMoney(plan.price)} USD</strong>
                      <div className="action-row compact">
                        <button className="secondary" type="button">
                          Stock {plan.availableStock}
                        </button>
                        <button onClick={() => void handleOpenPlan(plan.id, plan.groupId)} type="button">
                          Buy
                        </button>
                      </div>
                    </div>
                  </article>
                ))}

                {currentPlanCards.length === 0 ? (
                  <div className="empty-state">No plans are visible in this collection.</div>
                ) : null}
              </div>
            </section>

          </section>
          ) : null}

          {screen === "orders" ? (
          orderRouteId ? (
            <section className="split-board api-doc-board">
              <section className="panel storefront-panel">
                <div className="section-head">
                  <div>
                    <p className="eyebrow">Order detail</p>
                    <h3>{selectedOrder?.planName ?? "Loading order"}</h3>
                  </div>
                  <button className="secondary" onClick={() => navigateToScreen("orders")} type="button">
                    Back to orders
                  </button>
                </div>

                {selectedOrder ? (
                  <div className="stack">
                    <div className="detail-stack">
                      <Detail label="Public order ID" value={selectedOrder.id} />
                      <Detail label="Status" value={selectedOrder.status} />
                      <Detail label="Quantity" value={String(selectedOrder.quantity)} />
                      <Detail label="Total" value={`$${formatMoney(selectedOrder.totalVnd)} USD`} />
                      <Detail
                        label="Created"
                        value={new Date(selectedOrder.createdAt).toLocaleString("en-US")}
                      />
                    </div>

                    <label>
                      Delivered payload
                      <textarea readOnly value={selectedOrder.deliveredPayload ?? ""} />
                    </label>

                    <div className="action-row">
                      <button onClick={() => void handleDownloadOrder(selectedOrder.id)} type="button">
                        Download TXT
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="empty-state">Loading order detail...</div>
                )}
              </section>
            </section>
          ) : (
            <section className="split-board api-doc-board">
              <section className="panel storefront-panel">
                <div className="section-head">
                  <div>
                    <p className="eyebrow">Orders</p>
                    <h3>Delivered purchases</h3>
                  </div>
                </div>

                <form className="stack" onSubmit={handleOrderSearchSubmit}>
                  <label>
                    Search your orders
                    <input
                      placeholder="Order ID or delivered stock content"
                      value={orderSearchInput}
                      onChange={(event) => setOrderSearchInput(event.target.value)}
                    />
                  </label>
                  <div className="action-row">
                    <button disabled={busy} type="submit">
                      Search
                    </button>
                    {orderQuery ? (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() => {
                          setOrderSearchInput("");
                          setOrderQuery("");
                          setBusy(true);
                          void clientApi
                            .listOrders({ q: "" })
                            .then((orderList) => {
                              setOrders(orderList);
                              setSelectedOrder(null);
                              setOrderRouteId(null);
                            })
                            .catch((error) => {
                              setMessage(renderError(error));
                            })
                            .finally(() => {
                              setBusy(false);
                            });
                        }}
                        type="button"
                      >
                        Clear
                      </button>
                    ) : null}
                  </div>
                </form>

                <div className="timeline">
                  {orders.map((order) => (
                    <button className="timeline-row" key={order.id} onClick={() => void handleOpenOrder(order.id)} type="button">
                      <div className="timeline-copy">
                        <strong>{order.planName}</strong>
                        <small>Order ID: {order.id}</small>
                        <small>
                          {new Date(order.createdAt).toLocaleString("en-US")} • Qty {order.quantity}
                        </small>
                      </div>
                      <div className="order-meta">
                        <span className="chip subtle">{order.status}</span>
                        <strong>${formatMoney(order.totalVnd)}</strong>
                      </div>
                    </button>
                  ))}

                  {orders.length === 0 ? (
                    <div className="empty-state">
                      {orderQuery ? "No matching orders found." : "No orders yet."}
                    </div>
                  ) : null}
                </div>
              </section>
            </section>
          )
          ) : null}

          {screen === "account" ? (
          <section className="account-board">
            <section className="panel storefront-panel">
              <div className="section-head">
                <div>
                  <p className="eyebrow">Profile</p>
                  <h3>Account snapshot</h3>
                </div>
              </div>

              <div className="detail-stack">
                <Detail label="Login name" value={viewer.loginName ?? "No login"} />
                <Detail label="Email" value={viewer.email ?? "Missing"} />
                <Detail label="Display name" value={viewer.displayName ?? "No display name"} />
                <Detail label="Wallet" value={`$${formatMoney(walletBalance)} USD`} />
                <Detail
                  label="Token last used"
                  value={
                    viewer.apiTokenLastUsedAt
                      ? new Date(viewer.apiTokenLastUsedAt).toLocaleString("en-US")
                      : "Never"
                  }
                />
              </div>
            </section>

            <section className="panel storefront-panel">
              <div className="section-head">
                <div>
                  <p className="eyebrow">Security</p>
                  <h3>Update email and password</h3>
                </div>
              </div>

              <form className="stack" onSubmit={handleEmailUpdate}>
                <label>
                  Email
                  <input
                    placeholder="you@example.com"
                    type="email"
                    value={emailForm}
                    onChange={(event) => setEmailForm(event.target.value)}
                  />
                </label>
                <button className="secondary" disabled={busy} type="submit">
                  Save email
                </button>
              </form>

              <form className="stack separated-form" onSubmit={handleChangePassword}>
                <label>
                  Current password
                  <input
                    type="password"
                    value={changePasswordForm.currentPassword}
                    onChange={(event) =>
                      setChangePasswordForm((current) => ({
                        ...current,
                        currentPassword: event.target.value
                      }))
                    }
                  />
                </label>
                <label>
                  New password
                  <input
                    type="password"
                    value={changePasswordForm.newPassword}
                    onChange={(event) =>
                      setChangePasswordForm((current) => ({
                        ...current,
                        newPassword: event.target.value
                      }))
                    }
                  />
                </label>
                <label>
                  Confirm new password
                  <input
                    type="password"
                    value={changePasswordForm.confirmPassword}
                    onChange={(event) =>
                      setChangePasswordForm((current) => ({
                        ...current,
                        confirmPassword: event.target.value
                      }))
                    }
                  />
                </label>
                <button disabled={busy} type="submit">
                  Change password
                </button>
              </form>
            </section>

            <section className="panel storefront-panel">
              <div className="section-head">
                <div>
                  <p className="eyebrow">Top up</p>
                  <h3>Create a wallet top-up</h3>
                </div>
              </div>

              <div className="stack">
                <div className="preset-row">
                  {["1.000", "2.000", "5.000", "10.000"].map((amount) => (
                    <button
                      className={topupAmountInput === amount ? "secondary active-tone" : "secondary"}
                      key={amount}
                      onClick={() => setTopupAmountInput(amount)}
                      type="button"
                    >
                      ${amount}
                    </button>
                  ))}
                </div>

                <label>
                  Custom amount (USD)
                  <input
                    placeholder="1.050"
                    value={topupAmountInput}
                    onChange={(event) => setTopupAmountInput(event.target.value)}
                  />
                </label>

                <div className="action-row">
                  {topupMethods.map((method) => (
                    <button
                      disabled={busy}
                      key={method.methodCode}
                      onClick={() => void handleCreateTopup(method.methodCode)}
                      type="button"
                    >
                      {method.displayName}
                    </button>
                  ))}
                </div>

                {topupMethods.length === 0 ? (
                  <div className="empty-state">No top-up network is enabled right now.</div>
                ) : null}

                {activeTopup ? (
                  <div className="topup-card">
                    <div className="card-top">
                      <span className="chip">{humanizeTopupStatus(activeTopup.status)}</span>
                      <span className="chip subtle">Request #{activeTopup.id}</span>
                    </div>
                    {activeTopup.paymentUrl || activeTopup.depositAddress ? (
                      <div className="topup-qr-box">
                        <img
                          alt="Top-up QR code"
                          className="topup-qr-image"
                          src={buildTopupQrUrl(activeTopup.id, activeTopup.updatedAt ?? activeTopup.createdAt)}
                        />
                      </div>
                    ) : null}
                    <div className="detail-stack topup-details">
                      <Detail label="Wallet credit" value={`$${formatMoney(activeTopup.expectedWalletCreditVnd)} USD`} />
                      <Detail label="Network" value={activeTopup.sourceNetwork ?? "-"} />
                      <Detail
                        label="Requested amount"
                        value={
                          activeTopup.sourceAmountUsdtMicro && activeTopup.sourceCoin
                            ? `${formatTokenAmount(activeTopup.sourceAmountUsdtMicro, activeTopup.tokenDecimals ?? inferTokenDecimals(activeTopup.sourceNetwork))} ${activeTopup.sourceCoin}`
                            : "-"
                        }
                      />
                    </div>
                    <label>
                      Deposit address
                      <textarea readOnly value={activeTopup.depositAddress ?? ""} />
                    </label>
                    {activeTopup.depositAddressTag ? (
                      <label>
                        Tag / Memo
                        <input readOnly value={activeTopup.depositAddressTag} />
                      </label>
                    ) : null}
                    <div className="action-row">
                      <button
                        className="secondary"
                        onClick={() => void refreshActiveTopup()}
                        type="button"
                      >
                        Check now
                      </button>
                      {activeTopup.depositAddress ? (
                        <button
                          className="secondary"
                          onClick={() => void copyText(activeTopup.depositAddress ?? "")}
                          type="button"
                        >
                          Copy address
                        </button>
                      ) : null}
                    </div>
                    <small className="muted-note">
                      {isTopupPending(activeTopup.status)
                        ? "This page is checking the request automatically every 8 seconds. Wallet credit is based on the amount actually received on-chain."
                        : activeTopup.transactionId
                          ? `Transaction: ${activeTopup.transactionId}`
                          : `Expires at ${formatDateTime(activeTopup.expiresAt)}`}
                    </small>
                  </div>
                ) : (
                  <div className="empty-state">No active top-up request.</div>
                )}
              </div>
            </section>

            <section className="panel storefront-panel">
              <div className="section-head">
                <div>
                  <p className="eyebrow">Wallet ledger</p>
                  <h3>Recent movements</h3>
                </div>
              </div>

              <div className="timeline">
                {recentLedger.map((item) => (
                  <div className="timeline-row static" key={item.id}>
                    <div>
                      <strong>{humanizeLedgerType(item.ledgerType)}</strong>
                      <small>{new Date(item.createdAt).toLocaleString("en-US")}</small>
                    </div>
                    <span>{formatSignedMoney(item.amount)}</span>
                  </div>
                ))}

                {recentLedger.length === 0 ? (
                  <div className="empty-state">No wallet movements yet.</div>
                ) : null}
              </div>
            </section>
          </section>
          ) : null}

          {screen === "api" ? (
          <section className="split-board">
            <section className="panel storefront-panel">
              <div className="section-head">
                <div>
                  <p className="eyebrow">API token</p>
                  <h3>Use this with client endpoints</h3>
                </div>
              </div>

              <p className="plan-copy">
                Your token is meant for programmatic access. Combine it with visible plan IDs from
                the catalog to buy through API later.
              </p>

              <div className="detail-stack">
                <Detail label="Login name" value={viewer.loginName ?? "No login"} />
                <Detail
                  label="Created"
                  value={viewer.apiTokenCreatedAt ? new Date(viewer.apiTokenCreatedAt).toLocaleString("en-US") : "Not created yet"}
                />
                <Detail
                  label="Last used"
                  value={viewer.apiTokenLastUsedAt ? new Date(viewer.apiTokenLastUsedAt).toLocaleString("en-US") : "Never"}
                />
              </div>

              <div className="code-panel">
                <code>{viewer.apiToken ?? "No token"}</code>
              </div>

              <div className="action-row">
                <button className="secondary" onClick={() => void handleCopyToken()} type="button">
                  Copy token
                </button>
                <button disabled={busy} onClick={() => void handleRegenerateToken()} type="button">
                  Regenerate token
                </button>
              </div>
            </section>

            <section className="panel storefront-panel">
              <div className="section-head">
                <div>
                  <p className="eyebrow">API docs</p>
                  <h3>Client endpoints</h3>
                </div>
              </div>

              <p className="plan-copy">
                Use your token with these client endpoints to list collections, inspect plans,
                check balance, and place orders by visible plan ID.
              </p>

              <p className="muted-note">
                `price` and `balance` are USD strings with 3 decimal places.
              </p>

              <div className="stack">
                <div className="api-endpoint-doc">
                  <span className="eyebrow muted">Products list</span>
                  <div className="code-panel">
                    <code>{buildApiProductsExample()}</code>
                  </div>
                  <div className="code-panel">
                    <span className="eyebrow muted">Example response</span>
                    <code>{buildApiProductsResponseExample()}</code>
                  </div>
                </div>

                <div className="api-endpoint-doc">
                  <span className="eyebrow muted">Plan list of product</span>
                  <div className="code-panel">
                    <code>{buildApiProductPlansExample(apiProductIdExample)}</code>
                  </div>
                  <div className="code-panel">
                    <span className="eyebrow muted">Example response</span>
                    <code>{buildApiProductPlansResponseExample(apiProductIdExample)}</code>
                  </div>
                </div>

                <div className="api-endpoint-doc">
                  <span className="eyebrow muted">Plan info</span>
                  <div className="code-panel">
                    <code>{buildApiPlanInfoExample(apiPlanIdExample)}</code>
                  </div>
                  <div className="code-panel">
                    <span className="eyebrow muted">Example response</span>
                    <code>{buildApiPlanInfoResponseExample(apiPlanIdExample)}</code>
                  </div>
                </div>

                <div className="api-endpoint-doc">
                  <span className="eyebrow muted">Balance check</span>
                  <div className="code-panel">
                    <code>{buildApiBalanceExample()}</code>
                  </div>
                  <div className="code-panel">
                    <span className="eyebrow muted">Example response</span>
                    <code>{buildApiBalanceResponseExample()}</code>
                  </div>
                </div>

                <div className="api-endpoint-doc">
                  <span className="eyebrow muted">Buy order</span>
                  <div className="code-panel">
                    <code>{buildApiOrderExample(apiPlanIdExample)}</code>
                  </div>
                  <div className="code-panel">
                    <span className="eyebrow muted">Example response</span>
                    <code>{buildApiOrderResponseExample(apiPlanIdExample)}</code>
                  </div>
                </div>
              </div>
            </section>
          </section>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function MetricCard({ label, value }: { label: string; value: string }) {
  return (
    <article className="metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </article>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="detail-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function toLabel(value: Screen) {
  switch (value) {
    case "overview":
      return "Overview";
    case "catalog":
      return "Store";
    case "orders":
      return "Orders";
    case "account":
      return "Top-Up";
    case "api":
      return "API";
  }
}

function formatMoney(value: string) {
  return formatUsdMinorUnits(value);
}

function formatTokenAmount(value: string, tokenDecimals: number) {
  return formatTokenAtomicUnits(value, tokenDecimals);
}

function formatSignedMoney(value: string) {
  const numeric = BigInt(value);
  const prefix = numeric > 0n ? "+" : "";
  return `${prefix}$${formatMoney(value)}`;
}

function formatDateTime(value?: string | null) {
  return value ? new Date(value).toLocaleString("en-US") : "N/A";
}

function stripHtml(value: string) {
  return value.replace(/<[^>]+>/g, "").trim();
}

function summarizeText(value: string, fallback: string, maxLength = 140) {
  const normalized = value.trim();
  if (!normalized) {
    return fallback;
  }

  return normalized.length > maxLength
    ? `${normalized.slice(0, maxLength).trimEnd()}...`
    : normalized;
}

function renderPlanTitle(iconUrl: string | null | undefined, name: string) {
  return (
    <span className="plan-title-inline">
      {iconUrl ? <img alt="" className="plan-icon" src={iconUrl} /> : null}
      <span>{name}</span>
    </span>
  );
}

function renderProductTitle(iconUrl: string | null | undefined, name: string) {
  return (
    <span className="plan-title-inline">
      {iconUrl ? <img alt="" className="plan-icon" src={iconUrl} /> : null}
      <span>{name}</span>
    </span>
  );
}

function renderError(error: unknown) {
  const code =
    error instanceof Error && "code" in error && typeof error.code === "string"
      ? error.code
      : error instanceof Error
        ? error.message
        : "";

  switch (code) {
    case "INVALID_EMAIL":
      return "Enter a valid email address.";
    case "EMAIL_ALREADY_EXISTS":
      return "That email address is already in use.";
    case "LOGIN_NAME_ALREADY_EXISTS":
      return "That login name is already taken.";
    case "INVALID_LOGIN_INPUT":
      return "Enter your login name and password.";
    case "INVALID_CREDENTIALS":
      return "Login name or password is incorrect.";
    case "INVALID_CURRENT_PASSWORD":
      return "Current password is incorrect.";
    case "INVALID_PASSWORD_CHANGE_INPUT":
      return "Current password or new password is invalid.";
    case "INVALID_RESET_INPUT":
      return "Reset link or password is invalid.";
    case "INVALID_OR_EXPIRED_RESET_TOKEN":
      return "This reset link is invalid or has expired.";
    case "MAIL_SEND_UNAVAILABLE":
      return "We could not send the reset email right now. Please try again later.";
    case "SERVER_ERROR":
      return "Something went wrong. Please try again later.";
    default:
      return error instanceof Error ? error.message : "Unknown error";
  }
}

function humanizeDelivery(value: string) {
  switch (value) {
    case "code":
      return "Code";
    case "account":
      return "Account";
    case "support":
      return "Support";
    default:
      return value;
  }
}

function humanizeLedgerType(value: LedgerItem["ledgerType"]) {
  switch (value) {
    case "admin_adjust_credit":
      return "Admin credit";
    case "admin_adjust_debit":
      return "Admin debit";
    case "purchase_debit":
      return "Purchase";
    case "topup_credit":
      return "Top-up credit";
    case "refund_credit":
      return "Refund";
    case "coupon_credit":
      return "Coupon credit";
    case "chargeback_debit":
      return "Chargeback";
    default:
      return value;
  }
}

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

function isTopupPending(value: string) {
  return value === "pending" || value === "awaiting_confirmation";
}

function isTerminalTopupStatus(value: string) {
  return value === "completed" || value === "failed" || value === "cancelled" || value === "expired";
}

function inferTokenDecimals(network?: string | null) {
  return network?.toUpperCase() === "BEP20" ? 18 : 6;
}

function normalizePurchaseQuantity(value: string) {
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 1;
}

function calculatePlanTotalMinorUnits(
  plan: Pick<PlanDetail, "defaultPriceVnd" | "quantityPrices">,
  quantity: number
) {
  const matchingTier = plan.quantityPrices
    .filter((tier) => quantity >= tier.minQuantity)
    .at(-1);
  const unitPriceMinor = BigInt(matchingTier?.unitPriceVnd ?? plan.defaultPriceVnd);
  return (unitPriceMinor * BigInt(quantity)).toString();
}

function findOpenTopup(items: TopupItem[]) {
  return items.find((item) => isTopupPending(item.status)) ?? null;
}

function upsertTopup(items: TopupItem[], next: TopupItem) {
  const filtered = items.filter((item) => item.id !== next.id);
  return [next, ...filtered].sort((left, right) => {
    const leftTime = left.createdAt ? new Date(left.createdAt).getTime() : 0;
    const rightTime = right.createdAt ? new Date(right.createdAt).getTime() : 0;
    return rightTime - leftTime;
  });
}

function buildApiProductsExample() {
  return [
    `GET ${buildClientApiDocUrl("/client/products")}`,
    "Authorization: Bearer YOUR_API_TOKEN"
  ].join("\n");
}

function buildApiProductsResponseExample() {
  return JSON.stringify(
    [
      {
        productId: "12",
        productName: "Gmail Old",
        description: "Old Gmail accounts with stable login history.",
      }
    ],
    null,
    2
  );
}

function buildApiProductPlansExample(productId: string) {
  return [
    `GET ${buildClientApiDocUrl(`/client/products/${productId}/plans`)}`,
    "Authorization: Bearer YOUR_API_TOKEN"
  ].join("\n");
}

function buildApiProductPlansResponseExample(productId: string) {
  return JSON.stringify(
    {
      productId,
      productName: "Gmail Old",
      description: "Old Gmail accounts with stable login history.",
      plans: [
        {
          planId: "101",
          planName: "Gmail Old Basic",
          description: "1 old Gmail account.",
          price: "1.200",
          stock: 42
        }
      ]
    },
    null,
    2
  );
}

function buildApiPlanInfoExample(planId: string) {
  return [
    `GET ${buildClientApiDocUrl(`/client/plans/${planId}`)}`,
    "Authorization: Bearer YOUR_API_TOKEN"
  ].join("\n");
}

function buildApiPlanInfoResponseExample(planId: string) {
  return JSON.stringify(
    {
      planId,
      productName: "Gmail Old",
      planName: "Gmail Old Basic",
      description: "1 old Gmail account.",
      price: "1.200",
      stock: 42
    },
    null,
    2
  );
}

function buildApiBalanceExample() {
  return [
    `GET ${buildClientApiDocUrl("/client/balance")}`,
    "Authorization: Bearer YOUR_API_TOKEN"
  ].join("\n");
}

function buildApiBalanceResponseExample() {
  return JSON.stringify(
    {
      balance: "9.800"
    },
    null,
    2
  );
}

function buildApiOrderExample(planId: string) {
  return [
    `POST ${buildClientApiDocUrl("/client/orders")}`,
    "Authorization: Bearer YOUR_API_TOKEN",
    "",
    JSON.stringify({ planId, quantity: 1 }, null, 2)
  ].join("\n");
}

function buildApiOrderResponseExample(planId: string) {
  return JSON.stringify(
    {
      ok: true,
      orderId: "ord_demo_public_id",
      deliveredPayload: "email@example.com|password123",
      balanceAfter: "8.600",
      planName: `Plan ${planId}`,
      totalPrice: "1.200"
    },
    null,
    2
  );
}

function buildTopupQrUrl(topupId: string, version?: string) {
  const query = version ? `?v=${encodeURIComponent(version)}` : "";
  return `${CLIENT_API_BASE_URL}/web/topups/${topupId}/qr${query}`;
}

function buildClientApiDocUrl(path: string) {
  return `${CLIENT_API_BASE_URL.replace(/\/+$/, "")}${path}`;
}

function buildMarketBadge(name: string) {
  const normalized = name.trim();

  if (!normalized) {
    return "BT";
  }

  const words = normalized
    .split(/[\s_-]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }

  return normalized.slice(0, 2).toUpperCase();
}

async function copyText(value: string) {
  if (!navigator.clipboard) {
    throw new Error("Clipboard API is not available.");
  }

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
