import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Bell,
  BriefcaseBusiness,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  LayoutDashboard,
  Loader2,
  Menu,
  MessageCircle,
  RefreshCw,
  Search,
  Settings,
  Shield,
  ShoppingBag,
  Star,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { isOwnerAccount } from "../lib/messages.js";
import { getAdminOverview, getAdminOverviewErrorMessage } from "../lib/adminOverview.js";
import {
  filterCustomerDirectory,
  formatCustomerCreatedDate,
  getAdminCustomerDirectory,
  getAdminCustomerDirectoryErrorMessage,
} from "../lib/adminCustomerDirectory.js";
import {
  billingPeriods,
  createService,
  createServicePackage,
  deleteService,
  deleteServicePackage,
  duplicatePackageNameError,
  duplicateServiceNameError,
  filterAdminServices,
  formatFeatures,
  getAdminServiceCatalog,
  getAdminServiceCatalogErrorMessage,
  getAdminServicePackagesDirectory,
  getDeletePackageErrorMessage,
  getDeleteServiceErrorMessage,
  getSavePackageErrorMessage,
  getSaveServiceErrorMessage,
  maximumDeliveryDays,
  maximumPackageDescriptionLength,
  maximumPackageNameLength,
  maximumRevisions,
  maximumServiceDescriptionLength,
  maximumServiceNameLength,
  packagesForService,
  parseFeatures,
  supportLevels,
  updateService,
  updateServicePackage,
} from "../lib/adminServiceCatalog.js";
import { formatBillingPeriod } from "../lib/serviceCatalogDisplay.js";
import {
  filterAdminOrders,
  getAdminOrdersDirectory,
  getAdminOrdersDirectoryErrorMessage,
} from "../lib/adminOrdersDirectory.js";
import {
  adminReviewStatuses,
  filterAdminReviews,
  getAdminReviewsDirectory,
  getAdminReviewsDirectoryErrorMessage,
} from "../lib/adminReviewsDirectory.js";
import {
  adminReportStatuses,
  filterAdminReports,
  formatReportCategory,
  formatReportStatus,
  formatReportTargetType,
  getAdminReportsDirectory,
  getAdminReportsDirectoryErrorMessage,
} from "../lib/adminReportsDirectory.js";
import {
  getPlatformSettings,
  getPlatformSettingsErrorMessage,
  getSavePlatformSettingsErrorMessage,
  maximumEmailLength,
  maximumWebsiteDescriptionLength,
  maximumWebsiteNameLength,
  updatePlatformSettings,
  validatePlatformSettingsDraft,
} from "../lib/platformSettings.js";
import {
  adminActivityActions,
  adminActivityPageSize,
  formatActivityAction,
  formatActivityActorRole,
  formatActivityTime,
  getAdminActivityLog,
  getAdminActivityLogErrorMessage,
} from "../lib/adminActivityLog.js";
import { formatReviewRating, formatReviewStatus } from "../lib/reviews.js";
import {
  formatClientOrderDate,
  formatClientOrderPrice,
  formatClientOrderStatus,
} from "../lib/orders.js";
import AdminMessages from "./AdminMessages.jsx";
import { RequireOwner } from "../components/RouteGuards.jsx";

const navigation = [
  { key: "overview", label: "Overview", Icon: LayoutDashboard },
  { key: "messages", label: "Messages", Icon: MessageCircle },
  { key: "users", label: "Users", Icon: UserRound },
  { key: "services", label: "Services", Icon: BriefcaseBusiness },
  { key: "orders", label: "Orders", Icon: ShoppingBag },
  { key: "reviews", label: "Reviews", Icon: Star },
  { key: "reports", label: "Reports", Icon: ClipboardList },
  { key: "settings", label: "Platform settings", Icon: Settings },
  { key: "activity", label: "Activity log", Icon: Activity },
];

// Sections only the website owner may see. Hiding the link is defence-in-depth;
// each of these sections also carries a server-verified RequireOwner gate so a
// direct URL is blocked for approved admins and customers.
const ownerOnlyKeys = ["messages", "settings"];

// The only status filter the live catalog supports: the real is_active column.
// Preview-only statuses (pending/published/rejected) are not database fields and
// are not offered here.
const serviceStatusOptions = ["all", "active", "inactive"];

// The only status filter the live orders directory supports: the real status
// column, whose allowed values are pending / active / completed / rejected.
const orderStatusOptions = ["all", "pending", "active", "completed", "rejected"];

// The only status filter the live reviews directory supports: the real
// reviews.status column, whose allowed values are pending / published / rejected.
const reviewStatusOptions = ["all", ...adminReviewStatuses];

// The only status filter the live reports directory supports: the real
// reports.status column, whose allowed values are pending / reviewing / resolved
// / rejected (pending and reviewing are the open states).
const reportStatusOptions = ["all", ...adminReportStatuses];

function formatStatus(status) {
  return status === "published" ? "Published" : status.charAt(0).toUpperCase() + status.slice(1);
}

function EmptyState({ title, children }) {
  return (
    <div className="admin-empty">
      <span><BriefcaseBusiness size={20} /></span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

function AdminPageHeading({ eyebrow, title, children }) {
  return (
    <header className="admin-page-heading">
      <div>
        <span className="market-eyebrow">{eyebrow}</span>
        <h2>{title}</h2>
        {children && <p>{children}</p>}
      </div>
    </header>
  );
}

function AdminDashboard() {
  const { pathname } = useLocation();
  const { user, loading: authLoading } = useAuth();
  const activeSection = pathname.split("/")[2] || "overview";
  const activeItem = navigation.find((item) => item.key === activeSection) || navigation[0];
  const isMessagesSection = activeSection === "messages";
  const [isOwner, setIsOwner] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [serviceStatusFilter, setServiceStatusFilter] = useState("all");
  const [profileOpen, setProfileOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [servicePackages, setServicePackages] = useState([]);
  const [serviceForm, setServiceForm] = useState({ id: "", name: "", description: "", price: "", billingPeriod: "one_time", active: true });
  const [serviceSaving, setServiceSaving] = useState(false);
  const [serviceFormError, setServiceFormError] = useState("");
  const [serviceBusyId, setServiceBusyId] = useState("");
  const [packageForm, setPackageForm] = useState({
    serviceId: "",
    id: "",
    name: "",
    description: "",
    price: "",
    deliveryDays: "",
    revisions: "",
    supportLevel: "Standard",
    billingPeriod: "one_time",
    features: "",
    active: true,
  });
  const [packageSaving, setPackageSaving] = useState(false);
  const [packageFormError, setPackageFormError] = useState("");
  const [packageBusyId, setPackageBusyId] = useState("");
  const [settings, setSettings] = useState({
    websiteName: "",
    websiteDescription: "",
    contactEmail: "",
    supportEmail: "",
  });
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsLoadError, setSettingsLoadError] = useState("");
  const [settingsFormError, setSettingsFormError] = useState("");
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [activityEntries, setActivityEntries] = useState([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState("");
  const [activityRefreshKey, setActivityRefreshKey] = useState(0);
  const [activityActionFilter, setActivityActionFilter] = useState("all");
  const [activityActorRoleFilter, setActivityActorRoleFilter] = useState("all");
  const [activityLimit, setActivityLimit] = useState(adminActivityPageSize);
  const [overview, setOverview] = useState(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState("");
  const [customers, setCustomers] = useState([]);
  const [customersLoading, setCustomersLoading] = useState(false);
  const [customersError, setCustomersError] = useState("");
  const [customersRefreshKey, setCustomersRefreshKey] = useState(0);
  const [services, setServices] = useState([]);
  const [servicesLoading, setServicesLoading] = useState(false);
  const [servicesError, setServicesError] = useState("");
  const [servicesRefreshKey, setServicesRefreshKey] = useState(0);
  const [orders, setOrders] = useState([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState("");
  const [ordersRefreshKey, setOrdersRefreshKey] = useState(0);
  const [orderStatusFilter, setOrderStatusFilter] = useState("all");
  const [reviews, setReviews] = useState([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsError, setReviewsError] = useState("");
  const [reviewsRefreshKey, setReviewsRefreshKey] = useState(0);
  const [reviewStatusFilter, setReviewStatusFilter] = useState("all");
  const [reports, setReports] = useState([]);
  const [reportsLoading, setReportsLoading] = useState(false);
  const [reportsError, setReportsError] = useState("");
  const [reportsRefreshKey, setReportsRefreshKey] = useState(0);
  const [reportStatusFilter, setReportStatusFilter] = useState("all");

  // The Overview shows real server data. An approved admin cannot read the
  // profiles/orders tables directly (RLS exposes them to the owner only), so the
  // totals come from the read-only admin_overview() RPC, which authorizes the
  // caller with has_admin_access() and returns only approved, non-identifying data.
  useEffect(() => {
    if (activeSection !== "overview") return undefined;
    if (authLoading) return undefined;

    if (!user) {
      setOverview(null);
      setOverviewError("");
      setOverviewLoading(false);
      return undefined;
    }

    let active = true;
    setOverviewLoading(true);
    setOverviewError("");

    getAdminOverview()
      .then((data) => { if (active) { setOverview(data); setOverviewError(""); } })
      .catch((error) => { if (active) { setOverview(null); setOverviewError(getAdminOverviewErrorMessage(error)); } })
      .finally(() => { if (active) setOverviewLoading(false); });

    return () => { active = false; };
  }, [activeSection, user, authLoading]);

  // The Users section is a live, read-only customer directory. An approved admin
  // cannot read other profiles directly (RLS exposes them to the owner only), so
  // the list comes from the read-only admin_customer_directory() RPC, which
  // authorizes the caller with has_admin_access() and returns only display fields.
  useEffect(() => {
    if (activeSection !== "users") return undefined;
    if (authLoading) return undefined;

    if (!user) {
      setCustomers([]);
      setCustomersError("");
      setCustomersLoading(false);
      return undefined;
    }

    let active = true;
    setCustomersLoading(true);
    setCustomersError("");

    getAdminCustomerDirectory()
      .then((data) => { if (active) { setCustomers(data); setCustomersError(""); } })
      .catch((error) => { if (active) { setCustomers([]); setCustomersError(getAdminCustomerDirectoryErrorMessage(error)); } })
      .finally(() => { if (active) setCustomersLoading(false); });

    return () => { active = false; };
  }, [activeSection, user, authLoading, customersRefreshKey]);

  // The Services section is the live, editable catalog. An approved admin can
  // only read ACTIVE services through RLS (the owner-only policy exposes the
  // rest), so both the catalog and the flat package directory come from
  // has_admin_access()-gated RPCs. Every create, update, activate and delete is
  // also an RPC: the browser never writes a table and never sends a row id for a
  // new service or package.
  useEffect(() => {
    if (activeSection !== "services") return undefined;
    if (authLoading) return undefined;

    if (!user) {
      setServices([]);
      setServicePackages([]);
      setServicesError("");
      setServicesLoading(false);
      return undefined;
    }

    let active = true;
    setServicesLoading(true);
    setServicesError("");

    Promise.all([getAdminServiceCatalog(), getAdminServicePackagesDirectory()])
      .then(([catalog, packages]) => {
        if (!active) return;
        setServices(catalog);
        setServicePackages(packages);
        setServicesError("");
      })
      .catch((error) => {
        if (!active) return;
        setServices([]);
        setServicePackages([]);
        setServicesError(getAdminServiceCatalogErrorMessage(error));
      })
      .finally(() => { if (active) setServicesLoading(false); });

    return () => { active = false; };
  }, [activeSection, user, authLoading, servicesRefreshKey]);

  // The Orders section is a live, read-only directory. The only SELECT policies on
  // public.orders expose rows to the owning client and the owner; an approved admin
  // can read none of them directly. So the list comes from the read-only
  // admin_orders_directory() RPC, which authorizes the caller with
  // has_admin_access() and returns only the order display fields (no client id and
  // no client-written free text).
  useEffect(() => {
    if (activeSection !== "orders") return undefined;
    if (authLoading) return undefined;

    if (!user) {
      setOrders([]);
      setOrdersError("");
      setOrdersLoading(false);
      return undefined;
    }

    let active = true;
    setOrdersLoading(true);
    setOrdersError("");

    getAdminOrdersDirectory()
      .then((data) => { if (active) { setOrders(data); setOrdersError(""); } })
      .catch((error) => { if (active) { setOrders([]); setOrdersError(getAdminOrdersDirectoryErrorMessage(error)); } })
      .finally(() => { if (active) setOrdersLoading(false); });

    return () => { active = false; };
  }, [activeSection, user, authLoading, ordersRefreshKey]);

  // The Reviews section is a live, read-only directory. The only SELECT policies
  // on public.reviews expose rows to the reviewer and the owner; an approved admin
  // can read none of them directly. So the list comes from the read-only
  // admin_reviews_directory() RPC, which authorizes the caller with
  // has_admin_access() and returns only the review display fields (no reviewer id,
  // no moderator id and no moderation fields).
  useEffect(() => {
    if (activeSection !== "reviews") return undefined;
    if (authLoading) return undefined;

    if (!user) {
      setReviews([]);
      setReviewsError("");
      setReviewsLoading(false);
      return undefined;
    }

    let active = true;
    setReviewsLoading(true);
    setReviewsError("");

    getAdminReviewsDirectory()
      .then((data) => { if (active) { setReviews(data); setReviewsError(""); } })
      .catch((error) => { if (active) { setReviews([]); setReviewsError(getAdminReviewsDirectoryErrorMessage(error)); } })
      .finally(() => { if (active) setReviewsLoading(false); });

    return () => { active = false; };
  }, [activeSection, user, authLoading, reviewsRefreshKey]);

  // The Reports section is a live, read-only directory. The only SELECT policies
  // on public.reports expose rows to the reporter and the owner; an approved admin
  // can read none of them directly. So the list comes from the read-only
  // admin_reports_directory() RPC, which authorizes the caller with
  // has_admin_access() and returns only the report display fields (no reporter id,
  // no resolver id and no resolution fields).
  useEffect(() => {
    if (activeSection !== "reports") return undefined;
    if (authLoading) return undefined;

    if (!user) {
      setReports([]);
      setReportsError("");
      setReportsLoading(false);
      return undefined;
    }

    let active = true;
    setReportsLoading(true);
    setReportsError("");

    getAdminReportsDirectory()
      .then((data) => { if (active) { setReports(data); setReportsError(""); } })
      .catch((error) => { if (active) { setReports([]); setReportsError(getAdminReportsDirectoryErrorMessage(error)); } })
      .finally(() => { if (active) setReportsLoading(false); });

    return () => { active = false; };
  }, [activeSection, user, authLoading, reportsRefreshKey]);

  // The Activity Log is a live, server-persisted record. Entries are written by the
  // SECURITY DEFINER action functions (never from the browser), so the read comes
  // from the read-only admin_activity_log() RPC, which authorizes the caller with
  // has_admin_access() and returns only the action, actor role, summary and time —
  // never an actor id, name or email, and never a settings value.
  useEffect(() => {
    if (activeSection !== "activity") return undefined;
    if (authLoading) return undefined;

    if (!user) {
      setActivityEntries([]);
      setActivityError("");
      setActivityLoading(false);
      return undefined;
    }

    let active = true;
    setActivityLoading(true);
    setActivityError("");

    getAdminActivityLog({
      limit: activityLimit,
      offset: 0,
      action: activityActionFilter === "all" ? "" : activityActionFilter,
      actorRole: activityActorRoleFilter === "all" ? "" : activityActorRoleFilter,
    })
      .then((data) => { if (active) { setActivityEntries(data); setActivityError(""); } })
      .catch((error) => { if (active) { setActivityEntries([]); setActivityError(getAdminActivityLogErrorMessage(error)); } })
      .finally(() => { if (active) setActivityLoading(false); });

    return () => { active = false; };
  }, [activeSection, user, authLoading, activityRefreshKey, activityActionFilter, activityActorRoleFilter, activityLimit]);

  // Platform settings are a live, owner-only record. The read RPC is gated on the
  // server by public.is_owner(), so the load is skipped until this dashboard has
  // confirmed the viewer is the owner — an approved admin never triggers a
  // denied call, and the RequireOwner wrapper blocks the section for everyone
  // else. Values are loaded whenever the section opens, so a refresh restores them.
  useEffect(() => {
    if (activeSection !== "settings") return undefined;
    if (authLoading) return undefined;

    if (!user || !isOwner) {
      setSettingsLoading(false);
      setSettingsLoadError("");
      setSettingsFormError("");
      return undefined;
    }

    let active = true;
    setSettingsLoading(true);
    setSettingsLoadError("");
    setSettingsFormError("");

    getPlatformSettings()
      .then((data) => { if (active) { setSettings(data); setSettingsLoadError(""); } })
      .catch((error) => { if (active) setSettingsLoadError(getPlatformSettingsErrorMessage(error)); })
      .finally(() => { if (active) setSettingsLoading(false); });

    return () => { active = false; };
  }, [activeSection, user, authLoading, isOwner]);

  // The Messages and Platform Configuration links are owner-only and fail closed:
  // they stay hidden for guests, for customers, for approved admins and while the
  // server-side owner check is pending or unavailable. Hiding the link is only a
  // convenience — the inbox and the settings form keep their RequireOwner gate, so
  // a direct /admin/settings or /admin/messages URL is blocked too.
  useEffect(() => {
    if (authLoading) return undefined;
    if (!user) {
      setIsOwner(false);
      return undefined;
    }

    let active = true;
    isOwnerAccount()
      .then((owner) => { if (active) setIsOwner(owner); })
      .catch(() => { if (active) setIsOwner(false); });

    return () => { active = false; };
  }, [user, authLoading]);

  const visibleNavigation = useMemo(
    () => navigation.filter((item) => !ownerOnlyKeys.includes(item.key) || isOwner),
    [isOwner],
  );

  const filteredServicesList = useMemo(
    () => filterAdminServices(services, { query: search, status: serviceStatusFilter }),
    [services, search, serviceStatusFilter],
  );

  const filteredCustomers = useMemo(
    () => filterCustomerDirectory(customers, search),
    [customers, search],
  );

  const filteredOrdersList = useMemo(
    () => filterAdminOrders(orders, { query: search, status: orderStatusFilter }),
    [orders, search, orderStatusFilter],
  );

  const filteredReviewsList = useMemo(
    () => filterAdminReviews(reviews, { query: search, status: reviewStatusFilter }),
    [reviews, search, reviewStatusFilter],
  );

  const filteredReportsList = useMemo(
    () => filterAdminReports(reports, { query: search, status: reportStatusFilter }),
    [reports, search, reportStatusFilter],
  );

  // Overview, Users, Services (also editable), Orders, Reviews, Reports and the
  // Activity log are backed by live server data, and Platform settings is a live
  // owner-only record; the remaining sections are still browser previews.
  const isPreviewSection = !isMessagesSection
    && activeSection !== "overview"
    && activeSection !== "users"
    && activeSection !== "services"
    && activeSection !== "orders"
    && activeSection !== "reviews"
    && activeSection !== "reports"
    && activeSection !== "settings"
    && activeSection !== "activity";

  const overviewStats = [
    { key: "customers", label: "Total customers", Icon: UserRound, hint: "Customer profiles on file", value: overview?.totalCustomers },
    { key: "services", label: "Published services", Icon: BriefcaseBusiness, hint: "Active services in the catalog", value: overview?.publishedServices },
    { key: "pending", label: "Pending orders", Icon: ClipboardList, hint: "Orders awaiting action", value: overview?.pendingOrders },
    { key: "orders", label: "Total orders", Icon: ShoppingBag, hint: "All customer orders", value: overview?.totalOrders },
  ];

  const resetServiceForm = () => {
    setServiceForm({ id: "", name: "", description: "", price: "", billingPeriod: "one_time", active: true });
    setServiceFormError("");
  };

  const resetPackageForm = () => {
    setPackageForm({
      serviceId: "",
      id: "",
      name: "",
      description: "",
      price: "",
      deliveryDays: "",
      revisions: "",
      supportLevel: "Standard",
      billingPeriod: "one_time",
      features: "",
      active: true,
    });
    setPackageFormError("");
  };

  // Create or update one official service. The client check is a fast, friendly
  // message; the RPC re-validates every value and derives the slug id on the
  // server, so the browser never chooses an id.
  const saveService = async (event) => {
    event.preventDefault();
    if (serviceSaving) return;

    const duplicateError = duplicateServiceNameError(services, { name: serviceForm.name, id: serviceForm.id });
    if (duplicateError) {
      setServiceFormError(duplicateError);
      return;
    }

    setServiceFormError("");
    setServiceSaving(true);

    try {
      if (serviceForm.id) {
        const updated = await updateService({
          id: serviceForm.id,
          name: serviceForm.name,
          description: serviceForm.description,
          price: serviceForm.price,
          billingPeriod: serviceForm.billingPeriod,
          active: serviceForm.active,
        });
        setNotice(`Service “${updated?.name || serviceForm.name}” updated on the server.`);
      } else {
        const created = await createService({
          name: serviceForm.name,
          description: serviceForm.description,
          price: serviceForm.price,
          billingPeriod: serviceForm.billingPeriod,
          active: serviceForm.active,
        });
        setNotice(`Service “${created?.name || serviceForm.name}” added on the server.`);
      }
      resetServiceForm();
      setServicesRefreshKey((current) => current + 1);
    } catch (error) {
      setServiceFormError(getSaveServiceErrorMessage(error));
    } finally {
      setServiceSaving(false);
    }
  };

  const editService = (service) => {
    setServiceFormError("");
    setServiceForm({
      id: service.id,
      name: service.name,
      description: service.description,
      price: service.price === null ? "" : String(service.price),
      billingPeriod: service.billingPeriod,
      active: service.active !== false,
    });
  };

  // Activate / deactivate without leaving the list. The unchanged values are sent
  // back as-is so the update stays a whole-row write.
  const toggleServiceActive = async (service) => {
    setServiceBusyId(service.id);
    setServiceFormError("");
    try {
      await updateService({
        id: service.id,
        name: service.name,
        description: service.description,
        price: service.price,
        billingPeriod: service.billingPeriod,
        active: service.active !== true,
      });
      setNotice(`Service “${service.name}” ${service.active ? "deactivated" : "activated"} on the server.`);
      setServicesRefreshKey((current) => current + 1);
    } catch (error) {
      setServiceFormError(getSaveServiceErrorMessage(error));
    } finally {
      setServiceBusyId("");
    }
  };

  const performDeleteService = async (service) => {
    if (!window.confirm(`Delete the service “${service.name}”? This cannot be undone.`)) return;

    setServiceBusyId(service.id);
    setServiceFormError("");
    try {
      await deleteService(service.id);
      if (serviceForm.id === service.id) resetServiceForm();
      setNotice(`Service “${service.name}” deleted on the server.`);
      setServicesRefreshKey((current) => current + 1);
    } catch (error) {
      setServiceFormError(getDeleteServiceErrorMessage(error));
    } finally {
      setServiceBusyId("");
    }
  };

  // A service that still has packages cannot be deleted (the RPC refuses and the
  // foreign key backs it up), so the message explains what to remove first.
  const removeService = (service) => {
    setServiceFormError("");
    if (service.packageCount > 0) {
      setServiceFormError(`“${service.name}” still has ${service.packageCount} package${service.packageCount === 1 ? "" : "s"}. Delete its packages before deleting the service.`);
      return;
    }
    performDeleteService(service);
  };

  // Opens the package form pre-assigned to one service and matching its billing
  // period, so a monthly service never gets a one-time package by accident.
  const startAddPackage = (service) => {
    setPackageFormError("");
    setPackageForm({
      serviceId: service.id,
      id: "",
      name: "",
      description: "",
      price: "",
      deliveryDays: "",
      revisions: "",
      supportLevel: "Standard",
      billingPeriod: service.billingPeriod,
      features: "",
      active: true,
    });
  };

  // Create or update one package. Features are entered one per line and sent to
  // the RPC as an array; the RPC re-validates the whole row.
  const savePackage = async (event) => {
    event.preventDefault();
    if (packageSaving) return;

    const duplicateError = duplicatePackageNameError(servicePackages, {
      name: packageForm.name,
      id: packageForm.id,
      serviceId: packageForm.serviceId,
    });
    if (duplicateError) {
      setPackageFormError(duplicateError);
      return;
    }

    setPackageFormError("");
    setPackageSaving(true);

    const draft = {
      serviceId: packageForm.serviceId,
      name: packageForm.name,
      description: packageForm.description,
      price: packageForm.price,
      deliveryDays: packageForm.deliveryDays,
      revisions: packageForm.revisions,
      supportLevel: packageForm.supportLevel,
      billingPeriod: packageForm.billingPeriod,
      features: parseFeatures(packageForm.features),
      active: packageForm.active,
    };

    try {
      if (packageForm.id) {
        const updated = await updateServicePackage({ ...draft, id: packageForm.id });
        setNotice(`Package “${updated?.name || packageForm.name}” updated on the server.`);
      } else {
        const created = await createServicePackage(draft);
        setNotice(`Package “${created?.name || packageForm.name}” added on the server.`);
      }
      resetPackageForm();
      setServicesRefreshKey((current) => current + 1);
    } catch (error) {
      setPackageFormError(getSavePackageErrorMessage(error));
    } finally {
      setPackageSaving(false);
    }
  };

  const editPackage = (servicePackage) => {
    setPackageFormError("");
    setPackageForm({
      serviceId: servicePackage.serviceId,
      id: servicePackage.id,
      name: servicePackage.name,
      description: servicePackage.description,
      price: servicePackage.price === null ? "" : String(servicePackage.price),
      deliveryDays: String(servicePackage.deliveryDays),
      revisions: String(servicePackage.revisions),
      supportLevel: servicePackage.supportLevel,
      billingPeriod: servicePackage.billingPeriod,
      features: formatFeatures(servicePackage.features),
      active: servicePackage.active !== false,
    });
  };

  const togglePackageActive = async (servicePackage) => {
    setPackageBusyId(servicePackage.id);
    setPackageFormError("");
    try {
      await updateServicePackage({
        serviceId: servicePackage.serviceId,
        id: servicePackage.id,
        name: servicePackage.name,
        description: servicePackage.description,
        price: servicePackage.price,
        deliveryDays: servicePackage.deliveryDays,
        revisions: servicePackage.revisions,
        supportLevel: servicePackage.supportLevel,
        billingPeriod: servicePackage.billingPeriod,
        features: servicePackage.features,
        active: servicePackage.active !== true,
      });
      setNotice(`Package “${servicePackage.name}” ${servicePackage.active ? "deactivated" : "activated"} on the server.`);
      setServicesRefreshKey((current) => current + 1);
    } catch (error) {
      setPackageFormError(getSavePackageErrorMessage(error));
    } finally {
      setPackageBusyId("");
    }
  };

  const removePackage = async (servicePackage) => {
    if (!window.confirm(`Delete the package “${servicePackage.name}”? This cannot be undone.`)) return;

    setPackageBusyId(servicePackage.id);
    setPackageFormError("");
    try {
      await deleteServicePackage({ serviceId: servicePackage.serviceId, id: servicePackage.id });
      if (packageForm.id === servicePackage.id) resetPackageForm();
      setNotice(`Package “${servicePackage.name}” deleted on the server.`);
      setServicesRefreshKey((current) => current + 1);
    } catch (error) {
      setPackageFormError(getDeletePackageErrorMessage(error));
    } finally {
      setPackageBusyId("");
    }
  };

  // The owner-only save. Values are validated on the client for a fast, friendly
  // message and again on the server inside the RPC. Success and failure are both
  // surfaced; the saved row is echoed back from the server.
  const saveSettings = async (event) => {
    event.preventDefault();
    if (settingsSaving) return;

    const { values, error: validationError } = validatePlatformSettingsDraft(settings);
    if (validationError) {
      setSettingsFormError(validationError);
      return;
    }

    setSettingsFormError("");
    setSettingsSaving(true);

    try {
      const saved = await updatePlatformSettings(values);
      setSettings(saved);
      setNotice("Platform settings saved. The public website now shows these values.");
    } catch (error) {
      setSettingsFormError(getSavePlatformSettingsErrorMessage(error));
    } finally {
      setSettingsSaving(false);
    }
  };

  return (
    <main className="admin-shell">
      <aside className={`admin-sidebar${sidebarOpen ? " open" : ""}`}>
        <Link className="admin-brand" to="/" aria-label="NexTech home">
          <img className="admin-brand-logo" src="/images/nextech-logo.png" alt="" />
        </Link>
        <div className="admin-side-label">WORKSPACE</div>
        <nav className="admin-navigation" aria-label="Admin dashboard navigation">
          {visibleNavigation.map(({ key, label, Icon }) => (
            <Link
              key={key}
              className={`admin-nav-link${activeSection === key ? " active" : ""}`}
              to={key === "overview" ? "/admin" : `/admin/${key}`}
              onClick={() => setSidebarOpen(false)}
              aria-current={activeSection === key ? "page" : undefined}
            >
              <Icon size={17} aria-hidden="true" /><span>{label}</span>
            </Link>
          ))}
        </nav>
        <div className="admin-sidebar-foot">
          <Shield size={15} />
          <span>Server-verified access<br /><small>Owner &amp; approved admins</small></span>
        </div>
      </aside>

      {sidebarOpen && <button className="admin-sidebar-scrim" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}

      <div className="admin-content">
        <header className="admin-topbar">
          <button className="admin-menu-toggle" type="button" onClick={() => setSidebarOpen(true)} aria-label="Open dashboard navigation">
            <Menu size={19} />
          </button>
          {!isMessagesSection && (
            <div className="admin-search">
              <Search size={16} aria-hidden="true" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                aria-label={`Search ${activeItem.label.toLowerCase()}`}
                placeholder={`Search ${activeItem.label.toLowerCase()}...`}
              />
              {search && <button type="button" onClick={() => setSearch("")} aria-label="Clear search"><X size={14} /></button>}
            </div>
          )}
          <div className="admin-topbar-actions">
            <button type="button" className="admin-icon-button" aria-label="Notifications unavailable in preview" title="Notifications are not connected">
              <Bell size={17} />
            </button>
            <div className="admin-profile-wrap">
              <button className="admin-profile-button" type="button" onClick={() => setProfileOpen((current) => !current)} aria-expanded={profileOpen}>
                <span className="admin-avatar">TS</span>
                <span className="admin-profile-copy"><strong>Administrator</strong><small>Server-verified access</small></span>
                <ChevronDown size={14} />
              </button>
              {profileOpen && (
                <div className="admin-profile-menu">
                  <strong>Server-verified access</strong>
                  <p>Your admin access was confirmed on the server.</p>
                  <Link to="/admin-access" onClick={() => setProfileOpen(false)}>Admin access</Link>
                  <Link to="/" onClick={() => setProfileOpen(false)}>Visit marketplace</Link>
                </div>
              )}
            </div>
          </div>
        </header>

        <section className="admin-main">
          <div className="admin-heading-row">
            <div>
              <span className="market-eyebrow">NEXTECH · ADMIN WORKSPACE</span>
              <h1>{activeSection === "overview" ? "Platform overview" : activeItem.label}</h1>
              <p>{isMessagesSection
                ? "Read and reply to every customer conversation. Access is verified on the server before any message is written."
                : activeSection === "overview"
                  ? "Live totals and the most recent customer orders, read from the server for the owner and approved admins."
                  : activeSection === "users"
                    ? "Verified customer accounts read from the server. Account status is not tracked, so the real account role is shown."
                    : activeSection === "services"
                      ? "The official NexTech catalog, stored on the server. The owner and approved admins can add, edit, activate, deactivate and delete the services and packages customers order."
                      : activeSection === "orders"
                        ? "Live orders read from the server for the owner and approved admins. Client identity and client-written details are never shown, and this view is read-only."
                        : activeSection === "reviews"
                          ? "Live customer reviews read from the server for the owner and approved admins. Reviewer and moderator identities are never shown, and this view is read-only."
                          : activeSection === "reports"
                            ? "Live customer reports read from the server for the owner and approved admins. Reporter identity and personal information are never shown, and this view is read-only."
                            : activeSection === "settings"
                              ? "These values are stored on the server and shown on the public website. Only the verified owner can read or change them."
                              : activeSection === "activity"
                                ? "Records of administrative actions, written on the server as each action happens and read here for the owner and approved admins. Only the action, the actor's role and the time are shown."
                                : "Manage your marketplace preview and review platform activity."}</p>
            </div>
            {isPreviewSection && <div className="admin-status-chip"><span /> Demo mode</div>}
          </div>

          {isPreviewSection && (
            <div className="admin-security-notice" role="note">
              <AlertTriangle size={17} />
              <p><strong>Access is verified; this section is still a preview.</strong> Entry to this dashboard is checked on the server against the owner record and approved admins. This section has no live records yet, and preview changes are kept in browser memory only.</p>
            </div>
          )}

          {notice && <div className="admin-action-notice" role="status"><CheckCircle2 size={16} />{notice}<button type="button" onClick={() => setNotice("")} aria-label="Dismiss notice"><X size={14} /></button></div>}

          {isMessagesSection && (
            <RequireOwner>
              <AdminMessages />
            </RequireOwner>
          )}

          {activeSection === "overview" && (
            <>
              {overviewLoading && (
                <div className="admin-action-notice" role="status" aria-live="polite">
                  <Loader2 size={16} />
                  Loading live platform data from the server…
                </div>
              )}

              {!overviewLoading && overviewError && (
                <div className="admin-security-notice" role="alert">
                  <AlertTriangle size={17} />
                  <p><strong>Live data unavailable.</strong> {overviewError}</p>
                </div>
              )}

              <div className="admin-stats-grid">
                {overviewStats.map(({ key, label, Icon, hint, value }) => (
                  <article className="admin-stat-card" key={key}>
                    <span><Icon size={17} /></span>
                    <small>{label}</small>
                    <strong>{overviewLoading ? "…" : overviewError ? "Unavailable" : (value ?? "—")}</strong>
                    <p>{overviewError ? "Could not be read from the server" : hint}</p>
                  </article>
                ))}
              </div>

              <section className="admin-panel">
                <AdminPageHeading eyebrow="ORDER ACTIVITY" title="Recent orders">
                  The five most recent orders, read from the server. Customer identity is never included.
                </AdminPageHeading>
                {overviewLoading ? (
                  <EmptyState title="Loading recent orders">Fetching the latest orders from the server.</EmptyState>
                ) : overviewError ? (
                  <EmptyState title="Recent orders unavailable">{overviewError}</EmptyState>
                ) : overview?.recentOrders?.length ? (
                  <div className="admin-activity-list">
                    {overview.recentOrders.map((order, index) => (
                      <div className="admin-activity-row admin-order-card" key={`${order.createdAt}-${index}`}>
                        <span><ShoppingBag size={15} /></span>
                        <div>
                          <strong>{order.serviceName || "Service order"}{order.projectName ? ` · ${order.projectName}` : ""}</strong>
                          <small>{formatClientOrderStatus(order.status)} · {formatClientOrderPrice(order.price, order.currency)} · {formatClientOrderDate(order.createdAt)}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState title="No orders yet">When a customer places an order, it will appear here.</EmptyState>
                )}
              </section>
            </>
          )}

          {activeSection === "users" && (
            <section className="admin-panel">
              <AdminPageHeading eyebrow="CUSTOMER DIRECTORY" title="Users">
                Verified customer accounts, read from the server for the owner and approved admins. Public profiles have no account-status field, so the real account role is shown instead of an invented status.
              </AdminPageHeading>

              <div className="admin-filter-row" role="group" aria-label="Customer directory actions">
                <button
                  type="button"
                  className="admin-secondary-button"
                  onClick={() => setCustomersRefreshKey((current) => current + 1)}
                  disabled={customersLoading}
                >
                  <RefreshCw size={14} aria-hidden="true" /> {customersLoading ? "Refreshing…" : "Refresh"}
                </button>
              </div>

              {customersLoading && (
                <div className="admin-action-notice" role="status" aria-live="polite">
                  <Loader2 size={16} />
                  Loading the customer directory from the server…
                </div>
              )}

              {!customersLoading && customersError && (
                <div className="admin-security-notice" role="alert">
                  <AlertTriangle size={17} />
                  <p><strong>Customer directory unavailable.</strong> {customersError}</p>
                </div>
              )}

              {!customersLoading && !customersError && (filteredCustomers.length ? (
                <div className="admin-activity-list">
                  {filteredCustomers.map((customer, index) => (
                    <div className="admin-activity-row" key={`${customer.email}-${customer.createdAt}-${index}`}>
                      <span><UserRound size={15} /></span>
                      <div>
                        <strong>{customer.name || customer.username || "Unnamed customer"}</strong>
                        <small>
                          {[
                            customer.email || "No email on file",
                            customer.role ? formatStatus(customer.role) : "Customer",
                            formatCustomerCreatedDate(customer.createdAt),
                          ].join(" · ")}
                        </small>
                      </div>
                    </div>
                  ))}
                </div>
              ) : customers.length ? (
                <EmptyState title="No matching customers">No customer name matches this search. Try a different name.</EmptyState>
              ) : (
                <EmptyState title="No customer records yet">No verified customer accounts exist on the server yet.</EmptyState>
              ))}
            </section>
          )}

          {activeSection === "services" && (
            <section className="admin-panel">
              <AdminPageHeading eyebrow="SERVICE CATALOG" title="Services">
                The official NexTech catalog, stored on the server. Add, edit, activate, deactivate and delete the services and packages customers order. Customers only ever see active services and active packages.
              </AdminPageHeading>

              <form className="admin-form" onSubmit={saveService}>
                <label>Service name<input required maxLength={maximumServiceNameLength} value={serviceForm.name} onChange={(event) => setServiceForm((current) => ({ ...current, name: event.target.value }))} /></label>
                <label>Base price (PKR)<input required type="number" min="0" step="1" value={serviceForm.price} onChange={(event) => setServiceForm((current) => ({ ...current, price: event.target.value }))} /></label>
                <label>Billing period
                  <select value={serviceForm.billingPeriod} onChange={(event) => setServiceForm((current) => ({ ...current, billingPeriod: event.target.value }))}>
                    {billingPeriods.map((period) => (<option value={period} key={period}>{formatBillingPeriod(period)}</option>))}
                  </select>
                </label>
                <label>Description<input maxLength={maximumServiceDescriptionLength} value={serviceForm.description} onChange={(event) => setServiceForm((current) => ({ ...current, description: event.target.value }))} placeholder="Optional" /></label>
                <label className="admin-checkbox-field">
                  <input type="checkbox" checked={serviceForm.active} onChange={(event) => setServiceForm((current) => ({ ...current, active: event.target.checked }))} />
                  <span>Active (visible to customers)</span>
                </label>
                <div className="admin-form-actions">
                  <button className="admin-primary-button" type="submit" disabled={serviceSaving}>
                    {serviceSaving ? "Saving…" : serviceForm.id ? "Update service" : "Add service"}
                  </button>
                  {serviceForm.id && <button className="admin-secondary-button" type="button" onClick={resetServiceForm}>Cancel edit</button>}
                </div>
                {serviceFormError && <span className="seller-field-error" role="alert">{serviceFormError}</span>}
              </form>

              {packageForm.serviceId && (
                <form className="admin-form" onSubmit={savePackage}>
                  <label>Service
                    <select value={packageForm.serviceId} disabled={Boolean(packageForm.id)} onChange={(event) => setPackageForm((current) => ({ ...current, serviceId: event.target.value }))}>
                      {services.map((service) => (<option value={service.id} key={service.id}>{service.name}</option>))}
                    </select>
                  </label>
                  <label>Package name<input required maxLength={maximumPackageNameLength} value={packageForm.name} onChange={(event) => setPackageForm((current) => ({ ...current, name: event.target.value }))} /></label>
                  <label>Price (PKR)<input required type="number" min="0" step="1" value={packageForm.price} onChange={(event) => setPackageForm((current) => ({ ...current, price: event.target.value }))} /></label>
                  <label>Delivery days<input required type="number" min="0" max={maximumDeliveryDays} step="1" value={packageForm.deliveryDays} onChange={(event) => setPackageForm((current) => ({ ...current, deliveryDays: event.target.value }))} /></label>
                  <label>Revisions<input required type="number" min="0" max={maximumRevisions} step="1" value={packageForm.revisions} onChange={(event) => setPackageForm((current) => ({ ...current, revisions: event.target.value }))} /></label>
                  <label>Support level
                    <select value={packageForm.supportLevel} onChange={(event) => setPackageForm((current) => ({ ...current, supportLevel: event.target.value }))}>
                      {supportLevels.map((level) => (<option value={level} key={level}>{level}</option>))}
                    </select>
                  </label>
                  <label>Billing period
                    <select value={packageForm.billingPeriod} onChange={(event) => setPackageForm((current) => ({ ...current, billingPeriod: event.target.value }))}>
                      {billingPeriods.map((period) => (<option value={period} key={period}>{formatBillingPeriod(period)}</option>))}
                    </select>
                  </label>
                  <label>Description<input maxLength={maximumPackageDescriptionLength} value={packageForm.description} onChange={(event) => setPackageForm((current) => ({ ...current, description: event.target.value }))} placeholder="Optional" /></label>
                  <label>Features (one per line)<textarea rows={4} value={packageForm.features} onChange={(event) => setPackageForm((current) => ({ ...current, features: event.target.value }))} placeholder={"What is included\nAnother included item"} /></label>
                  <label className="admin-checkbox-field">
                    <input type="checkbox" checked={packageForm.active} onChange={(event) => setPackageForm((current) => ({ ...current, active: event.target.checked }))} />
                    <span>Active (visible to customers)</span>
                  </label>
                  <div className="admin-form-actions">
                    <button className="admin-primary-button" type="submit" disabled={packageSaving}>
                      {packageSaving ? "Saving…" : packageForm.id ? "Update package" : "Add package"}
                    </button>
                    <button className="admin-secondary-button" type="button" onClick={resetPackageForm}>Cancel</button>
                  </div>
                  {packageFormError && <span className="seller-field-error" role="alert">{packageFormError}</span>}
                </form>
              )}

              <div className="admin-filter-row" role="group" aria-label="Filter services by status">
                {serviceStatusOptions.map((status) => (
                  <button
                    key={status}
                    type="button"
                    className={serviceStatusFilter === status ? "active" : ""}
                    onClick={() => setServiceStatusFilter(status)}
                  >
                    {status === "all" ? "All" : formatStatus(status)}
                  </button>
                ))}
              </div>

              <div className="admin-filter-row" role="group" aria-label="Services catalog actions">
                <button
                  type="button"
                  className="admin-secondary-button"
                  onClick={() => setServicesRefreshKey((current) => current + 1)}
                  disabled={servicesLoading}
                >
                  <RefreshCw size={14} aria-hidden="true" /> {servicesLoading ? "Refreshing…" : "Refresh"}
                </button>
              </div>

              {servicesLoading && (
                <div className="admin-action-notice" role="status" aria-live="polite">
                  <Loader2 size={16} />
                  Loading the service catalog from the server…
                </div>
              )}

              {!servicesLoading && servicesError && (
                <div className="admin-security-notice" role="alert">
                  <AlertTriangle size={17} />
                  <p><strong>Service catalog unavailable.</strong> {servicesError}</p>
                </div>
              )}

              {!servicesLoading && !servicesError && (filteredServicesList.length ? (
                <div className="admin-activity-list">
                  {filteredServicesList.map((service) => {
                    const ownPackages = packagesForService(servicePackages, service.id);
                    return (
                      <article className="admin-category-row" key={service.id}>
                        <span className="admin-category-icon"><BriefcaseBusiness size={16} /></span>
                        <div>
                          <strong>{service.name || "Untitled service"}</strong>
                          <small>{[
                            service.active ? "Active" : "Inactive",
                            formatBillingPeriod(service.billingPeriod),
                            formatClientOrderPrice(service.price, service.currency),
                            `${ownPackages.length} package${ownPackages.length === 1 ? "" : "s"}`,
                          ].join(" · ")}</small>
                          {service.description && <small>{service.description}</small>}

                          {ownPackages.length ? (
                            <div className="admin-activity-list">
                              {ownPackages.map((servicePackage) => (
                                <div className="admin-category-row" key={servicePackage.id}>
                                  <div>
                                    <strong>{servicePackage.name || "Untitled package"}</strong>
                                    <small>{[
                                      servicePackage.active ? "Active" : "Inactive",
                                      formatClientOrderPrice(servicePackage.price, servicePackage.currency),
                                      formatBillingPeriod(servicePackage.billingPeriod),
                                      `${servicePackage.deliveryDays} day${servicePackage.deliveryDays === 1 ? "" : "s"}`,
                                      `${servicePackage.revisions} revision${servicePackage.revisions === 1 ? "" : "s"}`,
                                      servicePackage.supportLevel,
                                    ].join(" · ")}</small>
                                  </div>
                                  <button type="button" onClick={() => editPackage(servicePackage)}>Edit</button>
                                  <button type="button" onClick={() => togglePackageActive(servicePackage)} disabled={packageBusyId === servicePackage.id}>
                                    {servicePackage.active ? "Deactivate" : "Activate"}
                                  </button>
                                  <button type="button" className="danger" onClick={() => removePackage(servicePackage)} disabled={packageBusyId === servicePackage.id} aria-label={`Delete ${servicePackage.name}`}><Trash2 size={14} /></button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <small>No packages yet. Add at least one so customers can order this service.</small>
                          )}
                        </div>
                        <button type="button" onClick={() => startAddPackage(service)}>Add package</button>
                        <button type="button" onClick={() => editService(service)}>Edit</button>
                        <button type="button" onClick={() => toggleServiceActive(service)} disabled={serviceBusyId === service.id}>
                          {service.active ? "Deactivate" : "Activate"}
                        </button>
                        <button type="button" className="danger" onClick={() => removeService(service)} disabled={serviceBusyId === service.id} aria-label={`Delete ${service.name}`}><Trash2 size={14} /></button>
                      </article>
                    );
                  })}
                </div>
              ) : services.length ? (
                <EmptyState title="No matching services">No service matches this search or status filter. Try a different term or filter.</EmptyState>
              ) : (
                <EmptyState title="No services yet">No services exist in the catalog on the server yet.</EmptyState>
              ))}
            </section>
          )}

          {activeSection === "orders" && (
            <section className="admin-panel">
              <AdminPageHeading eyebrow="ORDER DIRECTORY" title="Orders">
                Live orders, read from the server for the owner and approved admins. Customer identity and the customer's written description and requirements are private and are never shown. This view is read-only.
              </AdminPageHeading>

              <div className="admin-filter-row" role="group" aria-label="Filter orders by status">
                {orderStatusOptions.map((status) => (
                  <button
                    key={status}
                    type="button"
                    className={orderStatusFilter === status ? "active" : ""}
                    onClick={() => setOrderStatusFilter(status)}
                  >
                    {status === "all" ? "All" : formatClientOrderStatus(status)}
                  </button>
                ))}
              </div>

              <div className="admin-filter-row" role="group" aria-label="Orders directory actions">
                <button
                  type="button"
                  className="admin-secondary-button"
                  onClick={() => setOrdersRefreshKey((current) => current + 1)}
                  disabled={ordersLoading}
                >
                  <RefreshCw size={14} aria-hidden="true" /> {ordersLoading ? "Refreshing…" : "Refresh"}
                </button>
              </div>

              {ordersLoading && (
                <div className="admin-action-notice" role="status" aria-live="polite">
                  <Loader2 size={16} />
                  Loading the orders directory from the server…
                </div>
              )}

              {!ordersLoading && ordersError && (
                <div className="admin-security-notice" role="alert">
                  <AlertTriangle size={17} />
                  <p><strong>Orders directory unavailable.</strong> {ordersError}</p>
                </div>
              )}

              {!ordersLoading && !ordersError && (filteredOrdersList.length ? (
                <div className="admin-activity-list">
                  {filteredOrdersList.map((order, index) => (
                    <div className="admin-activity-row admin-order-card" key={order.id || `${order.createdAt}-${index}`}>
                      <span><ShoppingBag size={15} /></span>
                      <div>
                        <strong>{order.serviceName || "Service order"}{order.projectName ? ` · ${order.projectName}` : ""}</strong>
                        <small>
                          {[
                            formatClientOrderStatus(order.status),
                            formatClientOrderPrice(order.price, order.currency),
                            formatClientOrderDate(order.createdAt),
                            order.id ? `ID ${order.id.slice(0, 8)}` : "No ID",
                          ].join(" · ")}
                        </small>
                      </div>
                    </div>
                  ))}
                </div>
              ) : orders.length ? (
                <EmptyState title="No matching orders">No order matches this search or status filter. Try a different term or filter.</EmptyState>
              ) : (
                <EmptyState title="No orders yet">No customer orders exist on the server yet.</EmptyState>
              ))}
            </section>
          )}

          {activeSection === "reviews" && (
            <section className="admin-panel">
              <AdminPageHeading eyebrow="CUSTOMER REVIEWS" title="Reviews">
                Live customer reviews, read from the server for the owner and approved admins. Reviewer and moderator identities are private and are never shown. This view is read-only.
              </AdminPageHeading>

              <div className="admin-filter-row" role="group" aria-label="Filter reviews by status">
                {reviewStatusOptions.map((status) => (
                  <button
                    key={status}
                    type="button"
                    className={reviewStatusFilter === status ? "active" : ""}
                    onClick={() => setReviewStatusFilter(status)}
                  >
                    {status === "all" ? "All" : formatReviewStatus(status)}
                  </button>
                ))}
              </div>

              <div className="admin-filter-row" role="group" aria-label="Reviews directory actions">
                <button
                  type="button"
                  className="admin-secondary-button"
                  onClick={() => setReviewsRefreshKey((current) => current + 1)}
                  disabled={reviewsLoading}
                >
                  <RefreshCw size={14} aria-hidden="true" /> {reviewsLoading ? "Refreshing…" : "Refresh"}
                </button>
              </div>

              {reviewsLoading && (
                <div className="admin-action-notice" role="status" aria-live="polite">
                  <Loader2 size={16} />
                  Loading the reviews directory from the server…
                </div>
              )}

              {!reviewsLoading && reviewsError && (
                <div className="admin-security-notice" role="alert">
                  <AlertTriangle size={17} />
                  <p><strong>Reviews directory unavailable.</strong> {reviewsError}</p>
                </div>
              )}

              {!reviewsLoading && !reviewsError && (filteredReviewsList.length ? (
                <div className="admin-activity-list">
                  {filteredReviewsList.map((review, index) => (
                    <div className="admin-activity-row" key={review.id || `${review.createdAt}-${index}`}>
                      <span><Star size={15} /></span>
                      <div>
                        <strong>{review.serviceName || "Service review"}</strong>
                        <small>{review.body ? review.body : "No written feedback."}</small>
                        <small>
                          {[
                            formatReviewRating(review.rating),
                            formatReviewStatus(review.status),
                            formatClientOrderDate(review.createdAt),
                          ].join(" · ")}
                        </small>
                      </div>
                    </div>
                  ))}
                </div>
              ) : reviews.length ? (
                <EmptyState title="No matching reviews">No review matches this search or status filter. Try a different term or filter.</EmptyState>
              ) : (
                <EmptyState title="No reviews yet">No customer reviews exist on the server yet.</EmptyState>
              ))}
            </section>
          )}

          {activeSection === "reports" && (
            <section className="admin-panel">
              <AdminPageHeading eyebrow="CUSTOMER REPORTS" title="Reports">
                Live customer reports, read from the server for the owner and approved admins. Reporter identity and personal information are private and are never shown. This view is read-only.
              </AdminPageHeading>

              <div className="admin-filter-row" role="group" aria-label="Filter reports by status">
                {reportStatusOptions.map((status) => (
                  <button
                    key={status}
                    type="button"
                    className={reportStatusFilter === status ? "active" : ""}
                    onClick={() => setReportStatusFilter(status)}
                  >
                    {status === "all" ? "All" : formatReportStatus(status)}
                  </button>
                ))}
              </div>

              <div className="admin-filter-row" role="group" aria-label="Reports directory actions">
                <button
                  type="button"
                  className="admin-secondary-button"
                  onClick={() => setReportsRefreshKey((current) => current + 1)}
                  disabled={reportsLoading}
                >
                  <RefreshCw size={14} aria-hidden="true" /> {reportsLoading ? "Refreshing…" : "Refresh"}
                </button>
              </div>

              {reportsLoading && (
                <div className="admin-action-notice" role="status" aria-live="polite">
                  <Loader2 size={16} />
                  Loading the reports directory from the server…
                </div>
              )}

              {!reportsLoading && reportsError && (
                <div className="admin-security-notice" role="alert">
                  <AlertTriangle size={17} />
                  <p><strong>Reports directory unavailable.</strong> {reportsError}</p>
                </div>
              )}

              {!reportsLoading && !reportsError && (filteredReportsList.length ? (
                <div className="admin-activity-list">
                  {filteredReportsList.map((report, index) => (
                    <div className="admin-activity-row" key={report.id || `${report.createdAt}-${index}`}>
                      <span><ClipboardList size={15} /></span>
                      <div>
                        <strong>
                          {`${formatReportTargetType(report.targetType)} · ${report.targetLabel || "Unnamed target"}`}
                        </strong>
                        <small>{`Category: ${formatReportCategory(report.category)}`}</small>
                        <small>{report.reason ? report.reason : "No reason provided."}</small>
                        <small>
                          {[
                            formatReportStatus(report.status),
                            formatClientOrderDate(report.createdAt),
                          ].join(" · ")}
                        </small>
                      </div>
                    </div>
                  ))}
                </div>
              ) : reports.length ? (
                <EmptyState title="No matching reports">No report matches this search or status filter. Try a different term or filter.</EmptyState>
              ) : (
                <EmptyState title="No reports yet">No customer reports exist on the server yet.</EmptyState>
              ))}
            </section>
          )}

          {activeSection === "settings" && (
            <RequireOwner
              signInMessage={<>Platform Configuration is limited to the NexTech owner. Sign in with the owner account to continue.</>}
              errorNote="Owner access could not be confirmed, so Platform Configuration stays closed."
              deniedMessage={<>This account is not the NexTech owner, so Platform Configuration is not available.</>}
            >
              <section className="admin-panel">
                <AdminPageHeading eyebrow="PLATFORM CONFIGURATION" title="Platform settings">
                  These values are stored on the server and shown on the public website. Only the verified owner can read or change them.
                </AdminPageHeading>

                {settingsLoading && (
                  <div className="admin-action-notice" role="status" aria-live="polite">
                    <Loader2 size={16} />
                    Loading platform settings from the server…
                  </div>
                )}

                {!settingsLoading && settingsLoadError && (
                  <div className="admin-security-notice" role="alert">
                    <AlertTriangle size={17} />
                    <p><strong>Platform settings unavailable.</strong> {settingsLoadError}</p>
                  </div>
                )}

                {!settingsLoading && !settingsLoadError && (
                  <form className="admin-form admin-settings-form" onSubmit={saveSettings}>
                    <label>Website name<input required maxLength={maximumWebsiteNameLength} value={settings.websiteName} onChange={(event) => setSettings((current) => ({ ...current, websiteName: event.target.value }))} /></label>
                    <label>Website description<textarea rows="3" maxLength={maximumWebsiteDescriptionLength} value={settings.websiteDescription} onChange={(event) => setSettings((current) => ({ ...current, websiteDescription: event.target.value }))} placeholder="Shown on the public website" /></label>
                    <label>Contact email<input type="email" maxLength={maximumEmailLength} value={settings.contactEmail} onChange={(event) => setSettings((current) => ({ ...current, contactEmail: event.target.value }))} /></label>
                    <label>Support email<input type="email" maxLength={maximumEmailLength} value={settings.supportEmail} onChange={(event) => setSettings((current) => ({ ...current, supportEmail: event.target.value }))} /></label>
                    <div className="admin-form-actions">
                      <button className="admin-primary-button" type="submit" disabled={settingsSaving}>
                        {settingsSaving ? "Saving…" : "Save settings"}
                      </button>
                    </div>
                    {settingsFormError && <span className="seller-field-error" role="alert">{settingsFormError}</span>}
                  </form>
                )}
              </section>
            </RequireOwner>
          )}

          {activeSection === "activity" && (
            <section className="admin-panel">
              <AdminPageHeading eyebrow="ADMIN ACTION HISTORY" title="Activity log">
                Administrative actions recorded on the server as they happen, read here for the owner and approved admins. Only the action, the actor&apos;s role and the time are recorded; actor identities, customer information and setting values are never stored here.
              </AdminPageHeading>

              <div className="admin-filter-row" role="group" aria-label="Filter activity by action">
                {["all", ...adminActivityActions].map((action) => (
                  <button
                    key={action}
                    type="button"
                    className={activityActionFilter === action ? "active" : ""}
                    onClick={() => { setActivityActionFilter(action); setActivityLimit(adminActivityPageSize); }}
                  >
                    {action === "all" ? "All actions" : formatActivityAction(action)}
                  </button>
                ))}
              </div>

              <div className="admin-filter-row" role="group" aria-label="Filter activity by actor role">
                {["all", "owner", "admin"].map((role) => (
                  <button
                    key={role}
                    type="button"
                    className={activityActorRoleFilter === role ? "active" : ""}
                    onClick={() => { setActivityActorRoleFilter(role); setActivityLimit(adminActivityPageSize); }}
                  >
                    {role === "all" ? "Owner & admins" : formatActivityActorRole(role)}
                  </button>
                ))}
              </div>

              <div className="admin-filter-row" role="group" aria-label="Activity log actions">
                <button
                  type="button"
                  className="admin-secondary-button"
                  onClick={() => setActivityRefreshKey((current) => current + 1)}
                  disabled={activityLoading}
                >
                  <RefreshCw size={14} aria-hidden="true" /> {activityLoading ? "Refreshing…" : "Refresh"}
                </button>
              </div>

              {activityLoading && (
                <div className="admin-action-notice" role="status" aria-live="polite">
                  <Loader2 size={16} />
                  Loading the activity log from the server…
                </div>
              )}

              {!activityLoading && activityError && (
                <div className="admin-security-notice" role="alert">
                  <AlertTriangle size={17} />
                  <p><strong>Activity log unavailable.</strong> {activityError}</p>
                </div>
              )}

              {!activityLoading && !activityError && (activityEntries.length ? (
                <>
                  <div className="admin-activity-list">
                    {activityEntries.map((entry) => (
                      <div className="admin-activity-row" key={entry.id}>
                        <span><Activity size={15} /></span>
                        <div>
                          <strong>{formatActivityAction(entry.action)}</strong>
                          <small>{entry.summary}</small>
                          <small>{`${formatActivityActorRole(entry.actorRole)} · ${formatActivityTime(entry.createdAt)}`}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                  {activityEntries.length >= activityLimit && (
                    <div className="admin-filter-row" role="group" aria-label="Load older activity">
                      <button
                        type="button"
                        className="admin-secondary-button"
                        onClick={() => setActivityLimit((current) => current + adminActivityPageSize)}
                        disabled={activityLoading}
                      >
                        Load older activity
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <EmptyState title="No recorded actions">
                  Administrative actions appear here as soon as they happen. Actions taken before the activity log was enabled were never recorded and cannot be recovered.
                </EmptyState>
              ))}
            </section>
          )}
        </section>
      </div>
    </main>
  );
}

export default AdminDashboard;
