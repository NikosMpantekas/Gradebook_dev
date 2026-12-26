import React, { useState, useEffect, useCallback, useRef } from "react";
import { Link as RouterLink, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Bell,
  Moon,
  Sun,
  Menu as MenuIcon,
  Palette,
  X,
} from "lucide-react";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Spinner } from "../ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  TooltipProvider,
} from "../ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { cn } from "../../lib/utils";
import { Switch } from "../ui/switch";
import { Label } from "../ui/label";
import { getDateLocale } from "../../utils/dateLocale";
import { useSelector, useDispatch } from "react-redux";
import { toggleDarkMode } from "../../features/ui/uiSlice";
import LanguageSwitcher from "../common/LanguageSwitcher";
import authService from "../../features/auth/authService";
import axiosInstance from "../../app/axios";
import { API_URL } from "../../config/appConfig";
import {
  getMyNotifications,
  markNotificationAsRead,
} from "../../features/notifications/notificationSlice";
import { useIsMobile } from "../hooks/use-mobile";
import { useTheme } from "../../contexts/ThemeContext";
import AccessibilityMenu from "../common/AccessibilityMenu";
import PushNotificationManager from "../../services/PushNotificationManager";

// Custom hook to fetch latest version from patch notes
const useLatestVersion = () => {
  const [version, setVersion] = useState("");
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const fetchLatestVersion = async () => {
      try {
        const response = await axiosInstance.get(
          `${API_URL}/api/patch-notes/public`,
          {
            timeout: 10000,
          },
        );

        if (response.data && response.data.length > 0) {
          // Sort patch notes by creation date (newest first) and get the latest version
          const sortedPatchNotes = response.data.sort(
            (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
          );
          const latestPatchNote = sortedPatchNotes[0];

          if (latestPatchNote.version) {
            setVersion(latestPatchNote.version);
          }
        }
      } catch (error) {
        if (
          error.name === "CanceledError" ||
          error.message?.includes("Duplicate request")
        ) {
          return;
        }
        console.error("Failed to fetch latest version:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchLatestVersion();
  }, []);

  return { version, isLoading };
};

const Header = ({ drawerWidth, handleDrawerToggle }) => {
  const { t } = useTranslation();
  const [notifMenuOpen, setNotifMenuOpen] = useState(false);
  const [contactUnreadCount, setContactUnreadCount] = useState(0);
  const [contactUnreadPreview, setContactUnreadPreview] = useState([]);
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const { user } = useSelector((state) => state.auth);
  const { darkMode } = useSelector((state) => state.ui);
  const { notifications } = useSelector((state) => state.notifications);
  const { getCurrentThemeData } = useTheme();

  const getDashboardPath = () => {
    if (user?.role === "superadmin") return "/superadmin/dashboard";
    if (user?.role === "admin") return "/app/admin";
    if (user?.role === "teacher") return "/app/teacher";
    if (user?.role === "student") return "/app/student";
    if (user?.role === "parent") return "/app/parent";
    return "/app/dashboard";
  };

  // Use the mobile detection hook instead of Tailwind breakpoints
  const isMobile = useIsMobile();

  // Push notification state
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushLoading, setPushLoading] = useState(false);
  const [pushError, setPushError] = useState(false);
  const pushManagerRef = useRef(null);

  // Load push notification state
  useEffect(() => {
    if (!user) return;
    let mounted = true;
    const load = async () => {
      try {
        if (!pushManagerRef.current) {
          pushManagerRef.current = new PushNotificationManager();
        }
        const userPref = user.pushNotificationEnabled !== false;
        const hasSub = await pushManagerRef.current.hasActiveSubscription();
        if (mounted) setPushEnabled(userPref && hasSub);
      } catch {
        /* ignore */
      }
    };
    load();
    return () => {
      mounted = false;
    };
  }, [user]);

  const handlePushToggle = async () => {
    if (!user || pushLoading) return;
    setPushLoading(true);
    setPushError(false);
    try {
      if (!pushManagerRef.current) {
        pushManagerRef.current = new PushNotificationManager();
      }
      const pm = pushManagerRef.current;
      if (pushEnabled) {
        await authService.updatePushNotificationPreference(false);
        await pm.updatePushNotificationPreference(false);
        const res = await pm.disablePushNotifications();
        if (res.success) {
          setPushEnabled(false);
        } else {
          await authService.updatePushNotificationPreference(true);
          await pm.updatePushNotificationPreference(true);
          setPushError(true);
          setTimeout(() => setPushError(false), 3000);
        }
      } else {
        await pm.clearExistingSubscription();
        const res = await pm.enablePushNotifications();
        if (res.success) {
          await authService.updatePushNotificationPreference(true);
          await pm.updatePushNotificationPreference(true);
          setPushEnabled(true);
        } else {
          await authService.updatePushNotificationPreference(false);
          await pm.updatePushNotificationPreference(false);
          setPushError(true);
          setTimeout(() => setPushError(false), 3000);
        }
      }
    } catch (e) {
      console.error("[Header] Push toggle error:", e);
      setPushError(true);
      setTimeout(() => setPushError(false), 3000);
    } finally {
      setPushLoading(false);
    }
  };

  // Get latest version from patch notes
  const { version: latestVersion } = useLatestVersion();

  // Check if version contains "beta"
  const isBetaVersion =
    latestVersion && latestVersion.toLowerCase().includes("beta");

  // Count unread notifications - forced to 0 for superadmins to prevent distracting badges
  const notifUnreadCount =
    user?.role === "superadmin"
      ? 0
      : notifications?.filter((n) => !n.isRead).length || 0;
  const combinedUnreadCount =
    (notifUnreadCount || 0) + (contactUnreadCount || 0);

  // Function to fetch contact unread count - using useCallback to prevent recreation
  const fetchContactUnread = useCallback(async () => {
    if (!user) return;
    try {
      const config = {
        headers: {
          Authorization: `Bearer ${user.token}`,
        },
      };

      if (user.role === "admin" || user.role === "superadmin") {
        // Admins: unread are messages with read === false in school scope
        const res = await axiosInstance.get(`${API_URL}/api/contact`, config);
        const unread = (res.data || []).filter((m) => m && m.read === false);
        setContactUnreadCount(unread.length);
        setContactUnreadPreview(unread.slice(0, 5));
      } else {
        // Regular users: unread are admin replies they haven't read
        const res = await axiosInstance.get(
          `${API_URL}/api/contact/user`,
          config,
        );
        const unread = (res.data || []).filter(
          (m) => m && m.status === "replied" && m.adminReply && !m.replyRead,
        );
        setContactUnreadCount(unread.length);
        setContactUnreadPreview(unread.slice(0, 5));
      }
    } catch (error) {
      if (
        error.name === "CanceledError" ||
        error.message?.includes("Duplicate request")
      ) {
        return;
      }
      console.error("Failed to fetch contact unread:", error);
    }
  }, [user]);
  useEffect(() => {
    fetchContactUnread();
  }, [fetchContactUnread]);

  // Listen for global refresh events to update counts instantly
  useEffect(() => {
    const handleRefresh = () => {
      console.log("[Header] Global refresh event received: re-fetching counts");
      fetchContactUnread();
      dispatch(getMyNotifications());
    };

    window.addEventListener("refreshHeaderCounts", handleRefresh);
    return () =>
      window.removeEventListener("refreshHeaderCounts", handleRefresh);
  }, [fetchContactUnread, dispatch]);

  // Fetch notifications on page load
  useEffect(() => {
    if (user?.token) {
      dispatch(getMyNotifications());
    }
  }, [dispatch, user?.token]);

  const handleDarkModeToggle = () => dispatch(toggleDarkMode());

  const handleNotificationsClose = () => setNotifMenuOpen(false);

  const handleViewNotification = async (id) => {
    handleNotificationsClose();

    // Mark notification as read when clicked
    try {
      await dispatch(markNotificationAsRead(id)).unwrap();
      // Refresh notifications to update the count
      dispatch(getMyNotifications());
    } catch (error) {
      console.error("Failed to mark notification as read:", error);
    }

    // Navigate to the appropriate notification detail page
    if (user?.role === "superadmin") {
      navigate(`/superadmin/notifications/${id}`);
    } else if (user?.role === "admin") {
      navigate(`/app/admin/notifications/${id}`);
    } else if (user?.role === "teacher") {
      navigate(`/app/teacher/notifications/${id}`);
    } else {
      navigate(`/app/notifications/${id}`);
    }
  };

  const handleViewContactMessages = () => {
    handleNotificationsClose();
    if (user?.role === "superadmin") {
      navigate("/superadmin/contact");
    } else if (user?.role === "admin") {
      navigate("/app/admin/contact");
    } else if (user?.role === "teacher") {
      navigate("/app/teacher/contact");
    } else if (user?.role === "student") {
      navigate("/app/student/contact");
    } else if (user?.role === "parent") {
      navigate("/app/parent/contact");
    } else {
      navigate("/app/contact-messages");
    }
  };

  const handleViewContactMessage = (id) => {
    // There may not be a dedicated detail route; open the contact list filtered.
    handleViewContactMessages();
  };

  const handleViewAllNotifications = () => {
    handleNotificationsClose();
    if (user?.role === "student") {
      navigate("/app/student/notifications");
    } else if (user?.role === "teacher") {
      navigate("/app/teacher/notifications");
    } else if (user?.role === "admin") {
      navigate("/app/admin/notifications/manage");
    } else if (user?.role === "superadmin") {
      navigate("/app/admin/notifications/manage");
    } else if (user?.role === "parent") {
      navigate("/app/parent/notifications");
    } else {
      navigate("/app/notifications");
    }
  };

  // Prepare notification preview
  const notifPreview = (notifications || [])
    .filter((n) => !n.isRead)
    .slice(0, 5);

  // Lock body scroll and listen for Escape while mobile fullscreen notification center is open
  useEffect(() => {
    if (!isMobile || !notifMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e) => {
      if (e.key === "Escape") setNotifMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isMobile, notifMenuOpen]);

  // Get themed translucent background color for header and frosted overlays
  const getThemedSurfaceBg = (darkOpacity, lightOpacity) => {
    const themeData = getCurrentThemeData();
    const opacity = darkMode ? darkOpacity : lightOpacity;
    if (!themeData) {
      return darkMode
        ? `rgba(24, 27, 32, ${opacity})`
        : `rgba(255, 255, 255, ${opacity})`;
    }

    try {
      const colors = darkMode
        ? themeData.darkColors || themeData.colors
        : themeData.colors;
      const bgHex = colors.background.replace("#", "");
      const bgR = parseInt(bgHex.substr(0, 2), 16);
      const bgG = parseInt(bgHex.substr(2, 2), 16);
      const bgB = parseInt(bgHex.substr(4, 2), 16);

      const primaryHex = colors.primary.replace("#", "");
      const pR = parseInt(primaryHex.substr(0, 2), 16);
      const pG = parseInt(primaryHex.substr(2, 2), 16);
      const pB = parseInt(primaryHex.substr(4, 2), 16);

      const blend = darkMode ? 0.04 : 0.02;
      const r = Math.round(bgR + (pR - bgR) * blend);
      const g = Math.round(bgG + (pG - bgG) * blend);
      const b = Math.round(bgB + (pB - bgB) * blend);

      return `rgba(${r}, ${g}, ${b}, ${opacity})`;
    } catch {
      return darkMode
        ? `rgba(24, 27, 32, ${opacity})`
        : `rgba(255, 255, 255, ${opacity})`;
    }
  };

  const themedHeaderBg = getThemedSurfaceBg(0.6, 0.7);
  const themedOverlayBg = getThemedSurfaceBg(0.76, 0.84);

  // Shared notification center sections for desktop popover and mobile fullscreen overlay
  const renderNotificationsSections = (fullscreen) => {
    const pushToggleRow = (
      <div
        className={cn(
          "flex items-center justify-between gap-3",
          fullscreen
            ? "border-b border-border/50 px-5 py-4"
            : "bg-muted/30 px-4 py-4",
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Label
            htmlFor="push-notif-toggle"
            className={cn(
              "font-medium cursor-pointer",
              fullscreen ? "text-base" : "text-xs",
              pushError ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {t("settings.pushNotifications", "Push Notifications")}
          </Label>
          {pushLoading && <Spinner size="sm" className="text-primary" />}
        </div>
        <Switch
          id="push-notif-toggle"
          checked={pushEnabled}
          onCheckedChange={handlePushToggle}
          disabled={pushLoading}
        />
      </div>
    );

    const rail = fullscreen ? "px-5" : "px-4";
    const headingSize = fullscreen ? "text-lg" : "text-sm";
    const countSize = fullscreen ? "min-w-6 h-6 px-2 text-xs" : "min-w-5 h-5 px-1.5 text-xs";
    const actionSize = fullscreen ? "text-sm" : "text-xs";
    const emptySize = fullscreen ? "text-sm pb-5" : "text-xs pb-4";
    const itemTitleSize = fullscreen ? "text-base" : "text-sm";
    const itemMetaSize = fullscreen ? "text-sm" : "text-xs";

    return (
      <>
        {fullscreen && pushToggleRow}

        <div
          className={cn(
            fullscreen && "flex-1 overflow-y-auto pb-[env(safe-area-inset-bottom,0px)]",
          )}
        >
          {/* Notifications section (hidden for superadmin) */}
          {user?.role !== "superadmin" && (
            <section className={cn("border-b", fullscreen ? "border-border/50" : "border-border")}>
              <div className={cn("flex items-center justify-between gap-3", fullscreen ? "pt-5 pb-3" : "pt-4 pb-2.5", rail)}>
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className={cn("font-semibold text-foreground truncate", headingSize)}>
                    {t("navigation.notifications", "Notifications")}
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center justify-center rounded-full font-medium tabular-nums shrink-0",
                      countSize,
                      notifUnreadCount > 0
                        ? "bg-primary/15 text-primary"
                        : "bg-muted text-muted-foreground",
                    )}
                  >
                    {notifUnreadCount}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleViewAllNotifications}
                  className={cn("font-medium text-primary hover:underline whitespace-nowrap py-1 -my-1 pl-2 shrink-0", actionSize)}
                >
                  {t("navigation.viewAll", "View All")}
                </button>
              </div>

              {notifPreview.length === 0 ? (
                <p className={cn("leading-relaxed text-muted-foreground/80", emptySize, rail)}>
                  {t("navigation.noUnreadNotifications", "No unread notifications")}
                </p>
              ) : (
                <div className="divide-y divide-border/40 pb-2">
                  {notifPreview.map((n) => (
                    <button
                      key={n._id}
                      type="button"
                      onClick={() => handleViewNotification(n._id)}
                      className={cn(
                        "w-full text-left transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none",
                        fullscreen ? "py-3.5" : "py-3",
                        rail,
                      )}
                    >
                      <div className="flex flex-col gap-1 min-w-0">
                        <p className={cn("font-medium text-foreground truncate", itemTitleSize)}>
                          {n.title || t("navigation.notifications", "Notification")}
                        </p>
                        <p className={cn("text-muted-foreground tabular-nums", itemMetaSize)}>
                          {new Date(n.createdAt).toLocaleString(getDateLocale())}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Contact Messages section */}
          <section className={cn(!fullscreen && "border-b border-border")}>
            <div className={cn("flex items-center justify-between gap-3", fullscreen ? "pt-5 pb-3" : "pt-4 pb-2.5", rail)}>
              <div className="flex items-center gap-2.5 min-w-0">
                <span className={cn("font-semibold text-foreground truncate", headingSize)}>
                  {t("navigation.contactMessages", "Contact Messages")}
                </span>
                <span
                  className={cn(
                    "inline-flex items-center justify-center rounded-full font-medium tabular-nums shrink-0",
                    countSize,
                    contactUnreadCount > 0
                      ? "bg-primary/15 text-primary"
                      : "bg-muted text-muted-foreground",
                  )}
                >
                  {contactUnreadCount}
                </span>
              </div>
              <button
                type="button"
                onClick={handleViewContactMessages}
                className={cn("font-medium text-primary hover:underline whitespace-nowrap py-1 -my-1 pl-2 shrink-0", actionSize)}
              >
                {t("navigation.viewAll", "View All")}
              </button>
            </div>

            {contactUnreadPreview.length === 0 ? (
              <p className={cn("leading-relaxed text-muted-foreground/80", emptySize, rail)}>
                {t("navigation.noUnreadContactMessages", "No unread contact messages")}
              </p>
            ) : (
              <div className="divide-y divide-border/40 pb-2">
                {contactUnreadPreview.map((m) => (
                  <button
                    key={m._id}
                    type="button"
                    onClick={() => handleViewContactMessage(m._id)}
                    className={cn(
                      "w-full text-left transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none",
                      fullscreen ? "py-3.5" : "py-3",
                      rail,
                    )}
                  >
                    <div className="flex flex-col gap-1 min-w-0">
                      <p className={cn("font-medium text-foreground truncate", itemTitleSize)}>
                        {m.subject || t("navigation.contactMessages", "Contact Message")}
                      </p>
                      {m.userName && (
                        <p className={cn("text-muted-foreground truncate", itemMetaSize)}>
                          {m.userName}
                        </p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>

        {!fullscreen && pushToggleRow}
      </>
    );
  };

  return (
    <TooltipProvider>
      <header
        className={cn(
          "fixed top-0 z-40 w-full border-b backdrop-blur-xl",
          "pt-[env(safe-area-inset-top)]",
          "shadow-sm",
          darkMode ? "border-[#2a3441]/30" : "border-border/30",
        )}
        style={{
          backgroundColor:
            typeof themedHeaderBg === "string" &&
            themedHeaderBg.startsWith("rgba")
              ? themedHeaderBg
              : undefined,
        }}
      >
        <div className="flex h-14 items-center px-4 lg:pl-0 lg:pr-6 w-full">
          {/* Sidebar toggle button - shown on mobile, tablet, and small desktop screens */}
          {isMobile && (
            <Button
              variant="ghost"
              size="icon"
              className="mr-3"
              onClick={() => {
                setNotifMenuOpen(false);
                handleDrawerToggle();
              }}
              aria-label="open drawer"
            >
              <MenuIcon className="h-6 w-6" />
            </Button>
          )}

          {/* Brand - Centered relative to the sidebar width (256px) on desktop */}
          <div className="flex flex-1 lg:flex-none lg:w-64 items-center justify-start lg:justify-center">
            <RouterLink
              to={user ? getDashboardPath() : "/"}
              className={cn(
                "flex items-center justify-start lg:justify-center",
                "no-underline text-foreground hover:text-primary",
              )}
            >
              <span
                className={cn(
                  "text-xl sm:text-2xl md:text-3xl font-light tracking-wide",
                  "relative inline-block",
                )}
              >
                GradeBook
                {isBetaVersion && (
                  <span className="relative -bottom-1 -right-0.5 text-primary text-xs font-light italic leading-none">
                    β
                  </span>
                )}
              </span>
            </RouterLink>
          </div>

          {/* Spacer to push user actions to the right on desktop */}
          <div className="hidden lg:block flex-1" />

          {/* User actions */}
          {user && (
            <div className="flex items-center space-x-3">
              {isMobile ? (
                <DropdownMenu onOpenChange={(open) => open && setNotifMenuOpen(false)}>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon">
                      <Palette className="h-5 w-5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-[280px] p-0 overflow-hidden dropdown-slide-in"
                    sideOffset={8}
                  >
                    <div className="px-4 py-2 border-b">
                      <p className="text-sm font-semibold">
                        {t("settings.appearance", "Appearance")}
                      </p>
                    </div>

                    <div className="py-1">
                      {/* Dark Mode Toggle as a Switch Item */}
                      <DropdownMenuItem
                        onClick={handleDarkModeToggle}
                        className="flex items-center gap-2 px-4 py-2 focus:bg-accent/50 cursor-pointer"
                      >
                        {darkMode ? (
                          <Sun className="h-4 w-4 text-primary" />
                        ) : (
                          <Moon className="h-4 w-4 text-primary" />
                        )}
                        <span className="text-sm font-medium">
                          {darkMode
                            ? t("settings.lightMode", "Light Mode")
                            : t("settings.darkMode", "Dark Mode")}
                        </span>
                      </DropdownMenuItem>
                    </div>

                    {/* Expanded Language Controls */}
                    <LanguageSwitcher variant="expanded" />

                    {/* Expanded Accessibility Controls */}
                    <AccessibilityMenu variant="expanded" />
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : (
                <>
                  <LanguageSwitcher variant="icon" />

                  <AccessibilityMenu />

                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={handleDarkModeToggle}
                      >
                        {darkMode ? (
                          <Sun className="h-5 w-5" />
                        ) : (
                          <Moon className="h-5 w-5" />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p>Toggle dark mode</p>
                    </TooltipContent>
                  </Tooltip>
                </>
              )}

              {isMobile ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className="relative"
                  aria-label={
                    notifMenuOpen
                      ? t("common.close", "Close")
                      : t("navigation.notifications", "Notifications")
                  }
                  aria-expanded={notifMenuOpen}
                  onClick={() => setNotifMenuOpen((prev) => !prev)}
                >
                  {notifMenuOpen ? (
                    <X className="size-5" />
                  ) : (
                    <>
                      <Bell className="size-5" />
                      {combinedUnreadCount > 0 && (
                        <Badge
                          variant="destructive"
                          className="absolute -top-1 -right-1 size-5 rounded-full p-0 flex items-center justify-center text-xs tabular-nums"
                        >
                          {combinedUnreadCount}
                        </Badge>
                      )}
                    </>
                  )}
                </Button>
              ) : (
                <DropdownMenu open={notifMenuOpen} onOpenChange={setNotifMenuOpen}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="relative"
                      aria-label={t("navigation.notifications", "Notifications")}
                    >
                      <Bell className="size-5" />
                      {combinedUnreadCount > 0 && (
                        <Badge
                          variant="destructive"
                          className="absolute -top-1 -right-1 size-5 rounded-full p-0 flex items-center justify-center text-xs tabular-nums"
                        >
                          {combinedUnreadCount}
                        </Badge>
                      )}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    className="w-[22rem] p-0 overflow-hidden dropdown-slide-in"
                    sideOffset={8}
                  >
                    {renderNotificationsSections(false)}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Mobile fullscreen frosted Notification Center (sits below popped-out z-40 header) */}
      {user && isMobile && notifMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("navigation.notifications", "Notifications")}
          className="fixed inset-x-0 bottom-0 z-30 flex flex-col backdrop-blur-2xl fade-in"
          style={{
            top: "calc(3.5rem + env(safe-area-inset-top, 0px))",
            backgroundColor: themedOverlayBg,
          }}
        >
          {renderNotificationsSections(true)}
        </div>
      )}
    </TooltipProvider>
  );
};

export default Header;
