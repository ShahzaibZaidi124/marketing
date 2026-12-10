import { Route, Routes, useLocation } from "react-router-dom";
import { useEffect } from "react";
import Header from "./components/Header.jsx";
import Footer from "./components/Footer.jsx";
import Home from "./pages/Home.jsx";
import Templates from "./pages/Templates.jsx";
import { About, Contact, Services } from "./pages/InfoPages.jsx";
import { NotFound, TemplateDetail } from "./pages/TemplateDetail.jsx";
import Demo from "./pages/Demo.jsx";
import Order from "./pages/Order.jsx";
import ExploreServices from "./pages/ExploreServices.jsx";
import ServiceDetails from "./pages/ServiceDetails.jsx";
import ServiceOrder from "./pages/ServiceOrder.jsx";
import PublicProfile from "./pages/PublicProfile.jsx";
import Messages from "./pages/Messages.jsx";
import CustomerDashboard from "./pages/CustomerDashboard.jsx";
import ClientProfile from "./pages/ClientProfile.jsx";
import {
  SellerDashboard,
  SellerIntro,
  SellerLogin,
  SellerProfileSetup,
  SellerRegistration,
} from "./pages/SellerPages.jsx";
import ServiceEditor from "./pages/ServiceEditor.jsx";
import AdminDashboard from "./pages/AdminDashboard.jsx";
import AdminAccess from "./pages/AdminAccess.jsx";
import AuthCallback from "./pages/AuthCallback.jsx";
import VerifyEmail from "./pages/VerifyEmail.jsx";
import ForgotPassword from "./pages/ForgotPassword.jsx";
import ResetPassword from "./pages/ResetPassword.jsx";
import { RequireAdminAccess, RequireAuth, RequireSeller } from "./components/RouteGuards.jsx";

function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [pathname, hash]);
  return null;
}

export default function App() {
  const { pathname } = useLocation();
  // "/admin-access" is a normal, header-bearing page; only the dashboard
  // ("/admin" and its children) hides the site chrome. The registration page
  // ("/seller/register") keeps the header but hides the footer, so it stays a
  // focused sign-up form without site navigation below it.
  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");
  const hideSiteHeader = isAdminRoute;
  const hideSiteFooter = isAdminRoute || pathname === "/seller/register";

  return (
    <>
      <ScrollToTop />
      {!hideSiteHeader && <Header />}
      <Routes>
        <Route path="/admin-access" element={<RequireAuth><AdminAccess /></RequireAuth>} />
        <Route path="/admin/*" element={<RequireAdminAccess><AdminDashboard /></RequireAdminAccess>} />
        <Route path="/" element={<Home />} />
        <Route path="/templates" element={<Templates />} />
        <Route path="/templates/:id" element={<TemplateDetail />} />
        <Route path="/demo/:id" element={<Demo />} />
        <Route path="/order/:id" element={<Order />} />
        <Route path="/services" element={<ExploreServices />} />
        <Route path="/services/:id/order" element={<ServiceOrder />} />
        <Route path="/services/:id" element={<ServiceDetails />} />
        <Route path="/profile/:username" element={<PublicProfile />} />
        <Route path="/messages" element={<RequireAuth><Messages /></RequireAuth>} />
        <Route path="/customer/dashboard" element={<CustomerDashboard />} />
        <Route path="/customer/orders/:orderId" element={<CustomerDashboard />} />
        <Route path="/customer/profile" element={<ClientProfile />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/seller" element={<SellerIntro />} />
        <Route path="/seller/register" element={<SellerRegistration />} />
        <Route path="/seller/profile" element={<SellerProfileSetup />} />
        <Route path="/seller/dashboard" element={<RequireSeller><SellerDashboard /></RequireSeller>} />
        <Route path="/seller/services/new" element={<RequireSeller><ServiceEditor /></RequireSeller>} />
        <Route path="/seller/services/:id/edit" element={<RequireSeller><ServiceEditor /></RequireSeller>} />
        <Route path="/seller/login" element={<SellerLogin />} />
        <Route path="/studio-services" element={<Services />} />
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      {!hideSiteFooter && <Footer />}
    </>
  );
}
