const { createHash, randomUUID } = require("node:crypto");
const RefreshSession = require("../models/refreshSessionModel");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const asyncHandler = require("../utils/asyncHandler");
const mongoose = require("mongoose");
const nodemailer = require("nodemailer");
const User = require("../models/userModel");
const Class = require("../models/classModel");
const logger = require("../utils/logger");
const Contact = require("../models/contactModel");
// Single database architecture - no need for multiDbConnect

const escapeHtml = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[ch]);

// Email service function for sending credentials via Brevo SMTP
const sendCredentialsEmail = async ({
  name,
  email,
  loginEmail,
  password,
  role,
  studentName,
}) => {
  // Create transporter for Brevo SMTP
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp-relay.brevo.com",
    port: process.env.SMTP_PORT || 587,
    secure: false, // false for port 587
    auth: {
      user: process.env.SMTP_USER, // Your Brevo account email
      pass: process.env.SMTP_PASS, // Your Brevo SMTP key
    },
  });

  const safeName = escapeHtml(name);
  const safeRole = escapeHtml(role);
  const safeStudentName = escapeHtml(studentName);
  const safeLoginEmail = escapeHtml(loginEmail);
  const safePassword = escapeHtml(password);

  const emailTemplate = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; background-color: #f9f9f9;">
      <div style="background-color: white; padding: 30px; border-radius: 10px; box-shadow: 0 2px 10px rgba(0,0,0,0.1);">
        <div style="text-align: center; margin-bottom: 30px;">
          <h1 style="color: #1976d2; margin: 0;">📚 GradeBook</h1>
          <p style="color: #666; margin: 5px 0 0 0;">Your Educational Management System</p>
        </div>

        <h2 style="color: #333; margin-bottom: 20px;">Welcome to GradeBook!</h2>

        <p style="color: #555; line-height: 1.6;">Hello <strong>${safeName}</strong>,</p>

        <p style="color: #555; line-height: 1.6;">
          Your account has been created in the GradeBook system with the role of <strong>${safeRole}</strong>.
          ${role === "parent" ? `This account is linked to your child <strong>${safeStudentName}</strong>, allowing you to monitor their academic progress, grades, and school communications.` : "You can now access the system using the credentials below."}
        </p>

        <div style="background-color: #f5f5f5; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #1976d2;">
          <h3 style="color: #1976d2; margin-top: 0;">🔐 Login Credentials</h3>
          <p style="margin: 10px 0;"><strong>Email:</strong> ${safeLoginEmail}</p>
          <p style="margin: 10px 0;"><strong>Password:</strong> <code style="background: #e3f2fd; padding: 4px 8px; border-radius: 4px; font-family: monospace;">${safePassword}</code></p>
        </div>

        <div style="background-color: #fff3cd; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ffc107;">
          <h4 style="color: #856404; margin-top: 0;">⚠️ Important Security Notice</h4>
          <p style="color: #856404; margin: 0; line-height: 1.5;">
            For your security, you will be required to change this password when you first log in.
            Please choose a strong, unique password that only you know.
          </p>
        </div>

        <div style="text-align: center; margin: 30px 0;">
          <a href="${process.env.FRONTEND_URL || "http://localhost:3000"}/login"
             style="background-color: #1976d2; color: white; padding: 12px 30px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: bold;">
            🚀 Login to GradeBook
          </a>
        </div>

        <hr style="border: none; border-top: 1px solid #eee; margin: 30px 0;">

        <p style="color: #888; font-size: 12px; text-align: center; margin: 0;">
          This email was sent from GradeBook System. If you did not expect this email, please contact your administrator.
        </p>
      </div>
    </div>
  `;

  const mailOptions = {
    from: `"${process.env.SMTP_FROM_NAME || "GradeBook System"}" <${process.env.SMTP_FROM_EMAIL || "mail@gradebook.pro"}>`,
    to: email,
    subject: `🎓 Welcome to GradeBook - Your Login Credentials`,
    html: emailTemplate,
    replyTo: process.env.SMTP_FROM_EMAIL || "mail@gradebook.pro",
  };

  await transporter.sendMail(mailOptions);
};

// NEW: Forgot password request handler
// @desc    Handle forgot password by notifying appropriate admin(s)
// @route   POST /api/users/forgot-password
// @access  Public
const forgotPasswordRequest = asyncHandler(async (req, res) => {
  const { email } = req.body || {};

  // Always respond generically to avoid account enumeration
  const genericOk = () =>
    res
      .status(200)
      .json({
        message:
          "If this email is registered, the appropriate administrator has been notified.",
      });

  if (!email || typeof email !== "string") {
    return genericOk();
  }

  try {
    // Try to find the user by email
    const user = await User.findOne({ email }).select(
      "_id name email role schoolId",
    );

    if (!user) {
      return genericOk();
    }

    // Resolve school name for display in the contact message
    let schoolName = "Μη διαθέσιμο";
    if (user.schoolId) {
      const School = require("../models/schoolModel");
      const school = await School.findById(user.schoolId).select("name").lean();
      if (school) schoolName = school.name;
    }

    console.log("[FORGOT-PASSWORD] Found user", {
      id: user._id?.toString(),
      name: user.name,
      email: user.email,
      role: user.role,
      schoolId: user.schoolId?.toString() || null,
      schoolName,
    });

    // Build a contact message entry that will appear in admins panel
    const subject = `[Επαναφορά Κωδικού] Αίτημα για ${user.email}`;

    const bodyLines = [
      `Ένας χρήστης ζήτησε επαναφορά κωδικού πρόσβασης.`,
      `Όνομα: ${user.name || "Μη διαθέσιμο"}`,
      `Email: ${user.email}`,
      `Ρόλος: ${user.role}`,
      `Φροντιστήριο: ${schoolName}`,
      "",
      "Αίτημα ενέργειας: Παρακαλώ επαναφέρετε τον κωδικό πρόσβασης του χρήστη μέσω του πίνακα διαχείρισης.",
    ].filter(Boolean);

    const contactDoc = await Contact.create({
      user: user._id,
      schoolId: user.schoolId || undefined,
      subject,
      message: bodyLines.join("\n"),
      userName: user.name || user.email,
      userEmail: user.email,
      userRole: user.role,
      status: "new",
      read: false,
      isBugReport: false,
      isPublicContact: false,
    });

    console.log("[FORGOT-PASSWORD] Contact message created", {
      contactId: contactDoc?._id?.toString(),
      subject,
      schoolId: contactDoc?.schoolId?.toString() || null,
    });

    return genericOk();
  } catch (err) {
    console.error("[FORGOT-PASSWORD] Handler error", {
      message: err.message,
      stack: err.stack,
    });
    return genericOk();
  }
});

// @desc    Authenticate a user
// @route   POST /api/users/login
// @access  Public
const loginUser = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const clientIp = req.ip;

  if (
    typeof email !== "string" ||
    typeof password !== "string" ||
    !email.trim() ||
    !password
  ) {
    res.status(400);
    throw new Error("Please provide a valid email and password");
  }

  logger.info("AUTH", `Login attempt for email: ${email}`, {
    ip: clientIp,
    userAgent: req.headers["user-agent"],
    requestPath: req.path,
  });

  // Special handling for superadmin logins - always check by role
  try {
    const isSuperAdmin = await User.findOne({ email, role: "superadmin" });

    logger.info("AUTH", "Superadmin check result", {
      email,
      found: !!isSuperAdmin,
      superadminId: isSuperAdmin?._id,
      hasPassword: !!isSuperAdmin?.password,
    });

    if (isSuperAdmin) {
      logger.info("AUTH", "Superadmin login attempt", {
        id: isSuperAdmin._id,
        name: isSuperAdmin.name,
        active: isSuperAdmin.active,
        createdAt: isSuperAdmin.createdAt,
        hasToken: false, // Not yet generated
      });

      // Verify superadmin password and login status
      if (isSuperAdmin.active === false) {
        logger.warn("AUTH", `Superadmin account is disabled`, {
          id: isSuperAdmin._id,
          email,
        });
        res.status(403);
        throw new Error(
          "Your account has been disabled. Please contact system administrator",
        );
      }

      const isMatch = await bcrypt.compare(password, isSuperAdmin.password);
      if (!isMatch) {
        logger.warn("AUTH", "Invalid superadmin password", {
          id: isSuperAdmin._id,
          email,
        });

        res.status(401);
        throw new Error("Invalid credentials");
      }

      // Update login timestamp and refresh token without triggering validation
      // Use updateOne instead of save to bypass validation that might require schoolId
      await User.updateOne(
        { _id: isSuperAdmin._id },
        {
          lastLogin: Date.now(),
          saveCredentials: req.body.saveCredentials || false,
        },
      );

      // Generate access token and refresh token for superadmin
      const accessToken = generateToken(isSuperAdmin._id);
      const userRefreshToken = await generateRefreshToken(isSuperAdmin._id);

      logger.info("AUTH", "Superadmin tokens generated", {
        id: isSuperAdmin._id,
        hasAccessToken: !!accessToken,
        hasRefreshToken: !!userRefreshToken,
        accessTokenLength: accessToken?.length,
        refreshTokenLength: userRefreshToken?.length,
      });

      // Prepare response object with detailed logging
      const responseObj = {
        _id: isSuperAdmin.id,
        name: isSuperAdmin.name,
        email: isSuperAdmin.email,
        role: isSuperAdmin.role,
        token: accessToken,
        refreshToken: userRefreshToken,
        saveCredentials: isSuperAdmin.saveCredentials,
        school: null,
        schoolId: null,
        schoolName: null,
        schools: [],
        directions: [],
        subjects: [],
        darkMode: isSuperAdmin.darkMode || false,
      };

      // Log the response object keys for debugging
      logger.info("AUTH", "Superadmin login response prepared", {
        responseKeys: Object.keys(responseObj),
        hasId: !!responseObj._id,
        role: responseObj.role,
        hasToken: !!responseObj.token,
      });

      // Return superadmin user information with all fields expected by frontend
      return res.json(responseObj);
    }
  } catch (error) {
    logger.error("AUTH", "Error during superadmin authentication", {
      error: error.message,
      stack: error.stack,
      email,
    });
    throw error; // Re-throw to be caught by error handler
  }

  // For non-superadmin users, determine the school based on email domain
  const emailDomain = email.split("@")[1];
  if (!emailDomain) {
    res.status(401);
    throw new Error("Invalid email format");
  }

  // Find the school associated with this email domain
  const school = await mongoose.model("School").findOne({ emailDomain });
  if (!school) {
    res.status(401);
    throw new Error(
      "Invalid email domain. Please use your school email address.",
    );
  }

  // In the single-database architecture, we find the user directly with schoolId filter
  try {
    // Find the user with the matching email and schoolId

    const user = await User.findOne({
      email,
      schoolId: school._id,
    });

    // If user not found
    if (!user) {
      res.status(401);
      throw new Error("Invalid credentials");
    }

    // Check if user account is active
    if (user.active === false) {
      res.status(403);
      throw new Error(
        "Your account has been disabled. Please contact administrator",
      );
    }

    // Check password
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      res.status(401);
      throw new Error("Invalid credentials");
    }

    // Update user's last login timestamp
    user.lastLogin = Date.now();
    user.saveCredentials = req.body.saveCredentials || false;
    await user.save();

    // Create a token that includes both user ID and school ID
    const token = generateToken(user._id, user.schoolId);

    // Get school feature permissions from the dedicated SchoolPermissions collection
    let schoolFeatures = null;
    if (user.schoolId) {
      const SchoolPermissions = mongoose.model("SchoolPermissions");

      // Try to find permissions for this school
      let permissions = await SchoolPermissions.findOne({
        schoolId: user.schoolId,
      });

      // If no permissions record exists yet, check legacy location and create one
      if (!permissions) {
        logger.info(
          "AUTH",
          "No dedicated permissions found, creating default permissions",
          {
            schoolId: user.schoolId,
          },
        );

        // Create default permissions using SchoolPermissions model (no legacy fallback)
        permissions = await SchoolPermissions.createDefaultPermissions(
          user.schoolId,
        );

        logger.info("AUTH", "Created new school permissions from legacy data", {
          schoolId: user.schoolId,
          features: Object.keys(permissions.features),
        });
      }

      // Use the features from permissions record
      if (permissions && permissions.features) {
        schoolFeatures = permissions.features;

        logger.info(
          "AUTH",
          "School features loaded from permissions collection",
          {
            schoolId: user.schoolId,
            features: Object.keys(permissions.features),
            lastModified: permissions.lastModifiedDate,
          },
        );
      }
    }

    logger.info("AUTH", "Regular user login successful", {
      userId: user._id,
      role: user.role,
      schoolId: user.schoolId,
      hasToken: true,
      tokenLength: token.length,
      hasSchoolFeatures: !!schoolFeatures,
    });

    const responseData = {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      schoolId: user.schoolId,
      school: user.school,
      schoolName: school ? school.name : null, // Add schoolName to login payload
      secretaryPermissions: user.secretaryPermissions,
      adminPermissions: user.adminPermissions,
      // Teacher permission fields
      canSendNotifications: user.canSendNotifications,
      canAddGradeDescriptions: user.canAddGradeDescriptions,
      // Profile fields
      mobilePhone: user.mobilePhone || "",
      personalEmail: user.personalEmail || "",
      dateOfBirth: user.dateOfBirth || "",
      department: user.department || "",
      // Include school feature permissions
      schoolFeatures,
      // First-login password change fields
      requirePasswordChange: user.requirePasswordChange,
      isFirstLogin: user.isFirstLogin,
      token,
    };

    // Add pack information for admin users
    if (user.role === "admin") {
      responseData.packType = user.packType || "lite";
      responseData.monthlyPrice = user.monthlyPrice || 0;
    }

    res.json(responseData);
  } catch (error) {
    console.error(`Login error: ${error.message}`);
    res.status(401);
    throw new Error(`Authentication failed: ${error.message}`);
  }
});

const hashRefreshToken = token => createHash("sha256").update(token).digest("hex");

function verifyRefreshToken(token) {
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    if (claims.type === "refresh" && mongoose.isObjectIdOrHexString(claims.sid)) return claims;
  } catch {}
  return null;
}

const refreshToken = asyncHandler(async (req, res) => {
  const token = req.body.refreshToken;
  const claims = verifyRefreshToken(token);
  if (!claims) return res.status(401).json({ message: "Invalid refresh token" });

  const user = await User.findById(claims.id).select("schoolId active sessionsRevokedAt");
  if (!user || user.active === false || (user.sessionsRevokedAt && claims.iat * 1000 < user.sessionsRevokedAt.getTime())) {
    return res.status(401).json({ message: "Session expired" });
  }

  const nextToken = signRefreshToken(user._id, claims.sid);
  const result = await RefreshSession.updateOne(
    { _id: claims.sid, userId: user._id, tokenHash: hashRefreshToken(token), expiresAt: { $gt: new Date() } },
    { $set: { tokenHash: hashRefreshToken(nextToken), expiresAt: new Date(jwt.decode(nextToken).exp * 1000) } }
  );
  if (!result.modifiedCount) return res.status(401).json({ message: "Session expired" });
  res.json({ token: generateToken(user._id, user.schoolId), refreshToken: nextToken, message: "Tokens refreshed successfully" });
});

const logoutUser = asyncHandler(async (req, res) => {
  const claims = verifyRefreshToken(req.body.refreshToken);
  if (claims) await RefreshSession.deleteOne({ _id: claims.sid, userId: claims.id });
  res.json({ message: "Logged out successfully", revokedToken: !!claims });
});

// @desc    Get user data
// @route   GET /api/users/me
// @access  Private
const getMe = asyncHandler(async (req, res) => {
  // Find user and populate all reference fields
  const user = await User.findById(req.user.id)
    .select("-password")
    // Populate both old and new field names for maximum compatibility
    .populate("school", "name") // Old: Single school field (students)
    .populate("schoolId", "name") // New: single DB tenant identifier
    .populate("direction", "name direction subject schoolBranch") // Legacy field now references Class model
    .populate("schools", "name") // New: Multiple schools array (teachers)
    .populate("directions", "name direction subject schoolBranch") // Legacy field now references Class model
    .populate("subjects", "name"); // Multiple subjects array (both roles)

  if (user) {
    // Convert to plain object to add pack fields if needed
    const userResponse = user.toObject();

    // Add pack information for admin users
    if (user.role === "admin") {
      userResponse.packType = user.packType || "lite";
      userResponse.monthlyPrice = user.monthlyPrice || 0;
    }

    // Ensure schoolName is set since frontend expects it
    if (userResponse.schoolId && userResponse.schoolId.name) {
      userResponse.schoolName = userResponse.schoolId.name;
    } else if (userResponse.school && userResponse.school.name) {
      userResponse.schoolName = userResponse.school.name;
    }

    res.status(200).json(userResponse);
  } else {
    res.status(404);
    throw new Error("User not found");
  }
});

// @desc    Update user profile
// @route   PUT /api/users/profile
// @access  Private
const updateProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id);

  if (user) {
    user.name = req.body.name || user.name;
    // user.email = req.body.email || user.email; // Email updates disabled for security to match frontend policy
    user.darkMode =
      req.body.darkMode !== undefined ? req.body.darkMode : user.darkMode;
    user.saveCredentials =
      req.body.saveCredentials !== undefined
        ? req.body.saveCredentials
        : user.saveCredentials;

    // Handle contact/profile fields
    if (req.body.phone !== undefined) user.mobilePhone = req.body.phone;
    if (req.body.mobilePhone !== undefined)
      user.mobilePhone = req.body.mobilePhone;
    if (req.body.contactEmail !== undefined)
      user.personalEmail = req.body.contactEmail;
    if (req.body.personalEmail !== undefined)
      user.personalEmail = req.body.personalEmail;
    if (req.body.dateOfBirth !== undefined)
      user.dateOfBirth = req.body.dateOfBirth;
    if (req.body.department !== undefined)
      user.department = req.body.department;

    // Handle avatar update if provided
    if (req.body.avatar) {
      user.avatar = req.body.avatar;
    }

    let passwordChanged = false;
    if (req.body.newPassword || req.body.password) {
      const passwordToSet = req.body.newPassword || req.body.password;
      if (
        !req.body.currentPassword ||
        !(await user.matchPassword(req.body.currentPassword))
      ) {
        res.status(401);
        throw new Error("Invalid current password");
      }
      user.password = passwordToSet;
      user.sessionsRevokedAt = new Date(Math.floor(Date.now() / 1000) * 1000);
      passwordChanged = true;
    }

    const updatedUser = await user.save();

    let newRefreshToken;
    if (passwordChanged) {
      await RefreshSession.deleteMany({ userId: updatedUser._id });
      newRefreshToken = await generateRefreshToken(updatedUser._id);
    }

    const responseData = {
      success: true,
      _id: updatedUser._id,
      name: updatedUser.name,
      email: updatedUser.email,
      role: updatedUser.role,
      darkMode: updatedUser.darkMode,
      saveCredentials: updatedUser.saveCredentials,
      avatar: updatedUser.avatar,
      mobilePhone: updatedUser.mobilePhone || "",
      personalEmail: updatedUser.personalEmail || "",
      dateOfBirth: updatedUser.dateOfBirth || "",
      department: updatedUser.department || "",
      schoolId: updatedUser.schoolId,
      token: generateToken(updatedUser._id, updatedUser.schoolId),
      ...(newRefreshToken && { refreshToken: newRefreshToken }),
    };

    // Add pack information for admin users
    if (updatedUser.role === "admin") {
      responseData.packType = updatedUser.packType || "lite";
      responseData.monthlyPrice = updatedUser.monthlyPrice || 0;
    }

    res.json(responseData);
  } else {
    res.status(404);
    throw new Error("User not found");
  }
});

// @desc    Get all users (admin only)
// @route   GET /api/users
// @access  Private/Admin
const getUsers = asyncHandler(async (req, res) => {
  try {
    let users = [];

    // Check if this is a request from a school-specific user
    if (req.school) {
      // In single-database architecture, we filter users by schoolId
      // Get all users for this school
      const rawUsers = await User.find({ schoolId: req.school._id })
        .select("-password")
        .populate("school", "name")
        .populate("direction", "name direction subject schoolBranch")
        .populate("subjects", "name")
        .populate("schools", "name")
        .populate("directions", "name direction subject schoolBranch")
        .lean();

      // Use the raw users directly since we're already using the main User model
      users = rawUsers;
    } else {
      // This is a superadmin or a user in the main database

      // Get users with common fields populated
      users = await User.find({})
        .select("-password")
        .populate("school", "name")
        .populate("direction", "name direction subject schoolBranch")
        .populate("subjects", "name")
        .populate("schools", "name")
        .populate("directions", "name direction subject schoolBranch")
        .lean();
    }

    // Process users to ensure consistent data structure
    const processedUsers = users.map((user) => {
      // Convert to plain object or use as is
      const userData = user.toObject ? user.toObject() : user;

      // CRITICAL: Ensure all contact fields are present and have at least empty string values
      if (!userData.contact) {
        userData.contact = {};
      }

      // Make sure contact fields are never undefined
      const contactFields = [
        "mobilePhone",
        "homePhone",
        "address",
        "city",
        "state",
        "zipCode",
        "emergencyContact",
        "emergencyPhone",
      ];

      contactFields.forEach((field) => {
        if (!userData.contact[field]) {
          userData.contact[field] = "";
        }
      });

      // Ensure school array for teachers even if empty
      if (userData.role === "teacher" && !userData.schools) {
        userData.schools = [];
      }

      // Ensure directions array for teachers even if empty
      if (userData.role === "teacher" && !userData.directions) {
        userData.directions = [];
      }

      // Ensure subjects array for teachers and students even if empty
      if (
        (userData.role === "teacher" || userData.role === "student") &&
        !userData.subjects
      ) {
        userData.subjects = [];
      }

      // Ensure proper structured school object for students
      if (userData.role === "student") {
        if (!userData.school && userData.schoolId) {
          userData.school = { _id: userData.schoolId, name: "Unknown School" };
        }
      }

      // Add secretary permissions if not present
      if (userData.role === "secretary" && !userData.secretaryPermissions) {
        userData.secretaryPermissions = {
          canManageGrades: false,
          canSendNotifications: false,
          canManageUsers: false,
          canManageSubjects: false,
        };
      }

      return userData;
    });

    res.status(200).json(processedUsers);
  } catch (error) {
    console.error("Error fetching users:", error.message);
    res.status(500);
    throw new Error("Server error: " + error.message);
  }
});

// @desc    Get users by role (admin, teacher, student, etc.)
// @route   GET /api/users/role/:role
// @access  Private/Admin/Teacher
const getUsersByRole = asyncHandler(async (req, res) => {
  const { role } = req.params;
  const validRoles = ["admin", "teacher", "student", "secretary", "parent"];

  if (!validRoles.includes(role)) {
    res.status(400);
    throw new Error(`Invalid role. Must be one of: ${validRoles.join(", ")}`);
  }

  try {
    // Check if requesting user is admin, teacher, or secretary
    const canAccess = ["admin", "teacher", "secretary", "superadmin"].includes(
      req.user.role,
    );
    if (!canAccess) {
      res.status(403);
      throw new Error("Not authorized to access user list by role");
    }

    // Apply schoolId filtering for multi-tenancy (except for superadmin)
    const filter = { role };
    if (req.user.role !== "superadmin" && req.user.schoolId) {
      filter.schoolId = req.user.schoolId;
    }

    // CLASS-BASED FILTERING FOR TEACHERS
    // If teacher is looking for students, only show students from their classes
    let users = [];

    if (req.user.role === "teacher" && role === "student") {
      // Get the teacher's classes first

      // Find classes where this teacher is assigned — scoped to their school
      const teacherClasses = await Class.find({
        schoolId: req.user.schoolId,
        teachers: req.user._id,
      }).lean();

      if (teacherClasses && teacherClasses.length > 0) {
        console.log(
          `Teacher has ${teacherClasses.length} assigned classes:`,
          teacherClasses.map((c) => c.name || c._id),
        );

        // Get all student IDs from these classes
        const studentIds = [];
        for (const cls of teacherClasses) {
          if (cls.students && cls.students.length > 0) {
            studentIds.push(...cls.students);
          }
        }

        // Remove duplicates from studentIds
        const uniqueStudentIds = [...new Set(studentIds)];

        // Add student IDs to filter
        if (uniqueStudentIds.length > 0) {
          filter._id = { $in: uniqueStudentIds };
        } else {
          // If teacher has no students, return empty array instead of all students

          return res.json([]);
        }
      } else {
        return res.json([]);
      }
    }

    users = await User.find(filter)
      .select("-password")
      .populate("school", "name")
      .populate("direction", "name direction subject schoolBranch")
      .populate("subjects", "name")
      .populate("schools", "name")
      .populate("directions", "name direction subject schoolBranch")
      .lean();

    return res.json(users); // Added return to ensure response completes
  } catch (error) {
    console.error(`Error in getUsersByRole (${role}):`, error.message);
    // Ensure we return proper error response
    return res.status(error.statusCode || 500).json({
      message: error.message || `Error retrieving ${role} list`,
    });
  }
});

// @desc    Get user by ID
// @route   GET /api/users/:id
// @access  Private/Admin
const getUserById = asyncHandler(async (req, res) => {
  try {
    // Check if id is a valid ObjectId
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      console.error(`Invalid user ID format: ${req.params.id}`);
      res.status(400);
      throw new Error("Invalid user ID format");
    }

    // Find the user with multi-tenancy filtering for regular admins
    // Superadmins can access any user
    const query = { _id: req.params.id };

    // If not superadmin, restrict to users in the same school
    if (req.user.role !== "superadmin") {
      query.schoolId = req.user.schoolId;
    }

    if (req.user.role !== "superadmin" && !req.user.schoolId) return res.status(403).json({ message: "School required" });
    const fullProfile = ["admin", "superadmin"].includes(req.user.role) || String(req.user._id) === req.params.id;
    if (!fullProfile) {
      const linked = req.user.role === "parent" && req.user.linkedStudentIds?.some(id => String(id) === req.params.id);
      if (!linked) return res.status(403).json({ message: "Profile access denied" });
      const student = await User.findOne({ ...query, role: "student" }).select("name");
      if (!student) return res.status(404).json({ message: "Student not found" });
      return res.json(student);
    }

    // Find user with populated fields
    const user = await User.findOne(query)
      .select("-password")
      .populate("school", "name domain")
      .populate("direction", "name direction subject schoolBranch")
      .populate("schools", "name domain")
      .populate("directions", "name direction subject schoolBranch")
      .populate("subjects", "name");

    if (!user) {
      console.error(`User not found with ID: ${req.params.id}`);
      res.status(404);
      throw new Error("User not found");
    }

    res.status(200).json(user);
  } catch (error) {
    console.error(`Error retrieving user by ID:`, error);
    if (!res.statusCode || res.statusCode === 200) {
      res.status(500);
    }
    throw error;
  }
});

// @desc    Update user by ID (for admin to edit user permissions/details)
// @route   PUT /api/users/:id
// @access  Private/Admin
const updateUser = asyncHandler(async (req, res) => {
  try {
    // Find the user with multi-tenancy filtering for regular admins
    // Superadmins can update any user
    const query = { _id: req.params.id };

    if (req.user.role !== "superadmin") {
      query.schoolId = req.user.schoolId;
    }

    const user = await User.findOne(query);

    if (!user) {
      console.error(
        `User with ID ${req.params.id} not found under active scope`,
      );
      res.status(404);
      throw new Error("User not found");
    }

    // Prevent non-superadmins from updating superadmin users or other admin accounts
    const isTargetOtherAdmin =
      user.role === "admin" && user._id.toString() !== req.user._id.toString();
    if (
      req.user.role !== "superadmin" &&
      (user.role === "superadmin" || isTargetOtherAdmin)
    ) {
      console.error(
        `Non-superadmin ${req.user.name} attempted to update privileged user`,
      );
      res.status(403);
      throw new Error("Not authorized to update this user");
    }

    // Update user fields if provided in the request
    if (req.body.name) user.name = req.body.name;
    if (req.body.email) user.email = req.body.email;
    if (req.body.role && req.body.role !== user.role) {
      const allowedRoles = ["teacher", "student", "secretary", "parent"];
      if (
        req.user.role !== "superadmin" &&
        (user.role === "admin" || !allowedRoles.includes(req.body.role))
      ) {
        res.status(403);
        throw new Error("Not authorized to assign this user role");
      }
      user.role = req.body.role;
    }
    if (req.body.isActive !== undefined) {
      if (typeof req.body.isActive !== "boolean") return res.status(400).json({ message: "isActive must be a boolean" });
      if (user.active && !req.body.isActive) user.sessionsRevokedAt = new Date();
      user.active = req.body.isActive;
    }
    if (req.body.mobilePhone !== undefined)
      user.mobilePhone = req.body.mobilePhone;
    if (req.body.personalEmail !== undefined)
      user.personalEmail = req.body.personalEmail;

    // Handle array fields specially - replacing the entire array if provided
    if (req.body.schools) {
      user.schools = req.body.schools;

      // CRITICAL FIX: Don't set school singular field for teachers/secretaries
      // This prevents schema validation errors with arrays vs single values
      if (user.role === "student" && req.body.school) {
        // Only set singular school field for students
        user.school = req.body.school;
      }
    } else if (req.body.school && user.role === "student") {
      // Handle singular school field - only for students
      user.school = req.body.school;
    }

    if (req.body.directions) {
      // Set the array field
      user.directions = req.body.directions;

      // CRITICAL FIX: Don't set direction singular field for teachers/secretaries
      // This prevents the casting error when trying to assign an array to a single ObjectId
      if (user.role === "student" && req.body.direction) {
        // Only set the singular direction field for students
        user.direction = req.body.direction;
      }
    } else if (req.body.direction && user.role === "student") {
      // Handle singular direction field - only for students
      user.direction = req.body.direction;
    }

    // Update subjects if provided
    if (req.body.subjects) {
      user.subjects = req.body.subjects;
    }

    // CRITICAL FIX: Handle teacher-specific permission fields
    if (user.role === "teacher") {
      // Handle canSendNotifications permission
      if (req.body.canSendNotifications !== undefined) {
        user.canSendNotifications = req.body.canSendNotifications;
      }

      // Handle canAddGradeDescriptions permission
      if (req.body.canAddGradeDescriptions !== undefined) {
        user.canAddGradeDescriptions = req.body.canAddGradeDescriptions;
      }
    }

    // Handle secretary permissions if present
    if (user.role === "secretary" && req.body.secretaryPermissions) {
      user.secretaryPermissions = {
        ...user.secretaryPermissions, // Keep existing permissions
        ...req.body.secretaryPermissions, // Apply updates
      };
    }

    // Only update password if provided and not empty
    if (req.body.password && req.body.password.trim() !== "") {
      const salt = await bcrypt.genSalt(10);
      user.password = await bcrypt.hash(req.body.password, salt);
    }

    // Save the updated user
    const updatedUser = await user.save();

    // Return the updated user without password
    res.status(200).json({
      _id: updatedUser._id,
      name: updatedUser.name,
      email: updatedUser.email,
      role: updatedUser.role,
      active: updatedUser.active,
      isActive: updatedUser.active,
      schools: updatedUser.schools,
      directions: updatedUser.directions,
      subjects: updatedUser.subjects,
      canSendNotifications: updatedUser.canSendNotifications,
      canAddGradeDescriptions: updatedUser.canAddGradeDescriptions,
      secretaryPermissions: updatedUser.secretaryPermissions,
      mobilePhone: updatedUser.mobilePhone,
      personalEmail: updatedUser.personalEmail,
      createdAt: updatedUser.createdAt,
      updatedAt: updatedUser.updatedAt,
    });
  } catch (error) {
    console.error("Error updating user:", error);
    res.status(res.statusCode >= 400 ? res.statusCode : 500);
    throw new Error(error.message || "Failed to update user");
  }
});

// @desc    Get all teachers for admin
// @route   GET /api/users/teachers
// @access  Private/Admin
const getTeachers = asyncHandler(async (req, res) => {
  try {
    const teachers = await User.find({
      schoolId: req.user.schoolId,
      role: "teacher",
      active: { $ne: false },
    })
      .select("_id name email")
      .lean();

    res.json(teachers);
  } catch (error) {
    console.error("Error fetching teachers:", error);
    res.status(500);
    throw new Error("Failed to fetch teachers");
  }
});

// @desc    Delete user
// @route   DELETE /api/users/:id
// @access  Private/Admin
const deleteUser = asyncHandler(async (req, res) => {
  try {
    // Check if id is a valid ObjectId
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      console.error(`Invalid user ID format: ${req.params.id}`);
      res.status(400);
      throw new Error("Invalid user ID format");
    }

    // Prevent users from deleting themselves
    if (req.params.id === req.user.id.toString()) {
      console.error(`User ${req.user.name} attempted to delete themselves`);
      res.status(400);
      throw new Error("Cannot delete your own account");
    }

    // Find the user with multi-tenancy filtering for regular admins
    // Superadmins can delete any user
    const query = { _id: req.params.id };

    // If not superadmin, restrict to users in the same school
    if (req.user.role !== "superadmin") {
      query.schoolId = req.user.schoolId;
    }

    // Find the user first to check if it exists
    const userToDelete = await User.findOne(query);

    if (!userToDelete) {
      console.error(`User not found with ID: ${req.params.id}`);
      res.status(404);
      throw new Error("User not found");
    }

    // Prevent deletion of superadmin or admin users by non-superadmins
    if (
      ["superadmin", "admin"].includes(userToDelete.role) &&
      req.user.role !== "superadmin"
    ) {
      console.error(
        `Non-superadmin ${req.user.name} attempted to delete privileged user`,
      );
      res.status(403);
      throw new Error("Cannot delete admin or superadmin users");
    }

    // Wrap cascading deletions in a transaction
    const session = await mongoose.startSession();
    await session.withTransaction(async () => {
      try {
        const Subscription = require("../models/subscriptionModel");
        await Subscription.deleteMany({ user: req.params.id }).session(session);
      } catch (subscriptionError) {
        console.warn(
          `PUSH_CLEANUP: Failed to clean up subscriptions`,
          subscriptionError.message,
        );
      }

      if (userToDelete.role === "student") {
        const Grade = require("../models/gradeModel");
        const Attendance = require("../models/attendanceModel");
        await Grade.deleteMany({ student: req.params.id }).session(session);
        await Attendance.deleteMany({ studentId: req.params.id }).session(
          session,
        );
      }

      await User.findByIdAndDelete(req.params.id).session(session);
    });
    session.endSession();

    res.json({
      message: `User ${userToDelete.name} deleted successfully`,
      deletedUser: {
        _id: userToDelete._id,
        name: userToDelete.name,
        email: userToDelete.email,
        role: userToDelete.role,
      },
    });
  } catch (error) {
    console.error(`Error in deleteUser:`, error.message);
    res.status(res.statusCode >= 400 ? res.statusCode : error.statusCode || 500);
    throw new Error(error.message || "Failed to delete user");
  }
});

// Generate JWT
// Generate main access token (short-lived)
const generateToken = (id, schoolId = null) => {
  const payload = { id };
  if (schoolId) {
    payload.schoolId = schoolId;
  }
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: "1d",
  });
};

const signRefreshToken = (id, sid) => jwt.sign(
  { id, sid, type: "refresh" }, process.env.JWT_SECRET, { expiresIn: "30d", jwtid: randomUUID() }
);

const generateRefreshToken = async id => {
  const sid = new mongoose.Types.ObjectId();
  const token = signRefreshToken(id, sid);
  await RefreshSession.create({ _id: sid, userId: id, tokenHash: hashRefreshToken(token), expiresAt: new Date(jwt.decode(token).exp * 1000) });
  return token;
};

// @desc    Change user password
// @route   POST /api/users/change-password
// @access  Private
const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  // Validate required fields
  if (!currentPassword || !newPassword) {
    res.status(400);
    throw new Error("Current password and new password are required");
  }

  // Validate new password length
  if (newPassword.length < 6) {
    res.status(400);
    throw new Error("New password must be at least 6 characters long");
  }

  try {
    // Get the current user
    const user = await User.findById(req.user._id);

    if (!user) {
      res.status(404);
      throw new Error("User not found");
    }

    // Verify current password
    const isCurrentPasswordValid = await bcrypt.compare(
      currentPassword,
      user.password,
    );

    if (!isCurrentPasswordValid) {
      res.status(400);
      throw new Error("Current password is incorrect");
    }

    // Check if new password is different from current
    const isSamePassword = await bcrypt.compare(newPassword, user.password);

    if (isSamePassword) {
      res.status(400);
      throw new Error("New password must be different from current password");
    }

    // Hash the new password
    const salt = await bcrypt.genSalt(10);
    const hashedNewPassword = await bcrypt.hash(newPassword, salt);

    // Update user password, clear first-login flags, and revoke old sessions
    user.password = hashedNewPassword;
    user.requirePasswordChange = false;
    user.isFirstLogin = false;
    user.sessionsRevokedAt = new Date(Math.floor(Date.now() / 1000) * 1000);

    await user.save();
    await RefreshSession.deleteMany({ userId: user._id });

    const newAccessToken = generateToken(user._id, user.schoolId);
    const newRefreshToken = await generateRefreshToken(user._id);

    res.json({
      message: "Password changed successfully",
      requirePasswordChange: false,
      isFirstLogin: false,
      token: newAccessToken,
      refreshToken: newRefreshToken,
    });
  } catch (error) {
    console.error(
      `Error changing password for user ${req.user._id}:`,
      error.message,
    );
    res.status(error.statusCode || 500);
    throw new Error(error.message || "Failed to change password");
  }
});

// @desc    Create parent account for existing student(s)
// @route   POST /api/users/create-parent
// @access  Private/Admin
const createParentAccount = asyncHandler(async (req, res) => {
  const {
    studentIds, // Now accepts array of student IDs
    parentName,
    parentEmail,
    parentPassword,
    parentMobilePhone,
    parentPersonalEmail,
    emailCredentials,
  } = req.body;

  // Validate required fields — studentIds is now optional (can create standalone parent)
  if (!parentName || !parentEmail || !parentPassword) {
    res.status(400);
    throw new Error("Parent name, email, and password are required");
  }

  const safeStudentIds = Array.isArray(studentIds) ? studentIds : [];

  try {
    // Verify all students exist and belong to admin's school (only if provided)
    let students = [];
    if (safeStudentIds.length > 0) {
      students = await User.find({
        _id: { $in: safeStudentIds },
        role: "student",
        schoolId: req.user.schoolId,
      });

      if (students.length !== safeStudentIds.length) {
        res.status(404);
        throw new Error("One or more students not found or not in your school");
      }
    }

    // Check if parent email already exists in this school
    const emailExists = await User.findOne({
      email: parentEmail,
      schoolId: req.user.schoolId,
    });

    if (emailExists) {
      // If parent already exists, link to additional students
      if (emailExists.role !== "parent") {
        res.status(400);
        throw new Error("Email already exists for a non-parent account");
      }

      // If no students provided just return the existing parent
      if (safeStudentIds.length === 0) {
        return res.status(200).json({
          _id: emailExists._id,
          name: emailExists.name,
          email: emailExists.email,
          role: emailExists.role,
          linkedStudentIds: emailExists.linkedStudentIds,
          mobilePhone: emailExists.mobilePhone,
          personalEmail: emailExists.personalEmail,
          message: "Parent account already exists",
        });
      }

      // Add new students to existing parent's linkedStudentIds
      const newStudentIds = safeStudentIds.filter(
        (id) =>
          !emailExists.linkedStudentIds
            .map((s) => s.toString())
            .includes(id.toString()),
      );

      if (newStudentIds.length === 0) {
        res.status(400);
        throw new Error("Parent is already linked to all specified students");
      }

      emailExists.linkedStudentIds.push(...newStudentIds);
      await emailExists.save();

      // Update students' parentIds arrays
      await User.updateMany(
        { _id: { $in: newStudentIds } },
        { $addToSet: { parentIds: emailExists._id } },
      );

      return res.status(200).json({
        _id: emailExists._id,
        name: emailExists.name,
        email: emailExists.email,
        role: emailExists.role,
        linkedStudentIds: emailExists.linkedStudentIds,
        linkedStudentNames: students.map((s) => s.name),
        mobilePhone: emailExists.mobilePhone,
        personalEmail: emailExists.personalEmail,
        message: "Parent linked to additional students",
      });
    }

    // Hash password for new parent
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(parentPassword, salt);

    // Create new parent account
    const parentData = {
      name: parentName,
      email: parentEmail,
      password: hashedPassword,
      role: "parent",
      schoolId: req.user.schoolId,
      linkedStudentIds: safeStudentIds,
      mobilePhone: parentMobilePhone || "",
      personalEmail: parentPersonalEmail || "",
      active: true,
      requirePasswordChange: true, // Force password change on first login
      isFirstLogin: true,
    };

    const parent = await User.create(parentData);

    // Update all students' parentIds arrays (only if students were provided)
    if (safeStudentIds.length > 0) {
      await User.updateMany(
        { _id: { $in: safeStudentIds } },
        { $addToSet: { parentIds: parent._id } },
      );
    }

    // Send credentials email if requested
    if (emailCredentials && parentEmail) {
      try {
        await sendCredentialsEmail({
          name: parentName,
          email: parentEmail,
          loginEmail: parentEmail,
          password: parentPassword,
          role: "parent",
          studentName: students.map((s) => s.name).join(", "),
        });
      } catch (emailError) {
        console.error("Failed to send parent credentials email:", emailError);
        // Don't fail the entire operation if email fails
      }
    }

    // Return parent account info (without password)
    res.status(201).json({
      _id: parent._id,
      name: parent.name,
      email: parent.email,
      role: parent.role,
      linkedStudentIds: parent.linkedStudentIds,
      linkedStudentNames: students.map((s) => s.name),
      mobilePhone: parent.mobilePhone,
      personalEmail: parent.personalEmail,
      createdAt: parent.createdAt,
    });
  } catch (error) {
    console.error("Error creating parent account:", error.message);
    res.status(error.statusCode || 500);
    throw new Error(error.message || "Failed to create parent account");
  }
});

// @desc    Get all parent accounts for student
// @route   GET /api/users/student/:studentId/parents
// @access  Private/Admin
const getParentsByStudent = asyncHandler(async (req, res) => {
  try {
    // Verify student exists and belongs to admin's school
    const student = await User.findOne({
      _id: req.params.studentId,
      role: "student",
      schoolId: req.user.schoolId,
    });

    if (!student) {
      res.status(404);
      throw new Error("Student not found or not in your school");
    }

    // Find all parent accounts linked to this student using the student's parentIds array
    const parents = await User.find({
      _id: { $in: student.parentIds || [] },
      role: "parent",
      schoolId: req.user.schoolId,
    }).select("-password");

    // Disable caching to ensure fresh parent data
    res.set({
      "Cache-Control": "no-cache, no-store, must-revalidate",
      Pragma: "no-cache",
      Expires: "0",
    });

    res.json({
      hasParents: parents.length > 0,
      parentCount: parents.length,
      parents: parents.map((parent) => ({
        _id: parent._id,
        name: parent.name,
        email: parent.email,
        role: parent.role,
        linkedStudentIds: parent.linkedStudentIds,
        totalLinkedStudents: parent.linkedStudentIds
          ? parent.linkedStudentIds.length
          : 0, // CRITICAL FIX: Add count for EditUser UI
        mobilePhone: parent.mobilePhone,
        personalEmail: parent.personalEmail,
        active: parent.active,
        createdAt: parent.createdAt,
      })),
    });
  } catch (error) {
    console.error("Error getting parents by student:", error.message);
    res.status(error.statusCode || 500);
    throw new Error(error.message || "Failed to get parent accounts");
  }
});

// @desc    Get all students data for parent dashboard
// @route   GET /api/users/parent/students-data
// @access  Private/Parent
const getStudentsDataForParent = asyncHandler(async (req, res) => {
  try {
    // Verify user is a parent
    if (req.user.role !== "parent") {
      res.status(403);
      throw new Error("Access denied. Parent role required.");
    }

    // Debug parent user data
    console.log("Parent user data:", {
      id: req.user._id,
      email: req.user.email,
      role: req.user.role,
      hasLinkedStudentIds: !!req.user.linkedStudentIds,
      linkedStudentIdsCount: req.user.linkedStudentIds?.length || 0,
      linkedStudentIds: req.user.linkedStudentIds,
    });

    // Get all parent's linked students
    const students = await User.find({
      _id: { $in: req.user.linkedStudentIds },
      role: "student",
      schoolId: req.user.schoolId,
    }).select("-password");

    console.log("Found linked students:", {
      studentsCount: students.length,
      studentIds: students.map((s) => s._id),
      studentNames: students.map((s) => s.name),
    });

    if (students.length === 0) {
      res.status(404);
      throw new Error("No linked students found");
    }

    const Grade = require("../models/gradeModel");
    const Notification = require("../models/notificationModel");

    // Get data for each student
    const studentsData = await Promise.all(
      students.map(async (student) => {
        // Get recent grades for this student
        const recentGrades = await Grade.find({
          schoolId: req.user.schoolId,
          student: student._id,
        })
          .populate("subject", "name")
          .populate("teacher", "name")
          .sort({ createdAt: -1 })
          .limit(5); // Limit per student to avoid too much data

        // Get recent notifications for this student within the parent's school
        const recentNotifications = await Notification.find({
          schoolId: req.user.schoolId,
          "recipients.user": student._id,
        })
          .populate("sender", "name")
          .sort({ createdAt: -1 })
          .limit(5); // Limit per student

        return {
          student: {
            _id: student._id,
            name: student.name,
            email: student.email,
            mobilePhone: student.mobilePhone,
            personalEmail: student.personalEmail,
            active: student.active,
            createdAt: student.createdAt,
          },
          recentGrades: recentGrades.map((grade) => ({
            _id: grade._id,
            value: grade.value,
            subject: grade.subject?.name || "Unknown Subject",
            teacher: grade.teacher?.name || "Unknown Teacher",
            description: grade.description,
            createdAt: grade.createdAt,
          })),
          recentNotifications: recentNotifications.map((notification) => ({
            _id: notification._id,
            title: notification.title,
            message: notification.message,
            sender: notification.sender?.name || notification.senderName || "System",
            priority: notification.priority,
            createdAt: notification.createdAt,
          })),
        };
      }),
    );

    // Also get combined recent activity across all students
    const allStudentIds = students.map((s) => s._id);

    const allRecentGrades = await Grade.find({
      schoolId: req.user.schoolId,
      student: { $in: allStudentIds },
    })
      .populate("student", "name")
      .populate("subject", "name")
      .populate("teacher", "name")
      .sort({ createdAt: -1 })
      .limit(10);

    const allRecentNotifications = await Notification.find({
      schoolId: req.user.schoolId,
      "recipients.user": { $in: allStudentIds },
    })
      .populate("sender", "name")
      .sort({ createdAt: -1 })
      .limit(10);

    res.json({
      studentsCount: students.length,
      studentsData,
      combinedRecentGrades: allRecentGrades.map((grade) => ({
        _id: grade._id,
        value: grade.value,
        studentName: grade.student?.name || "Unknown Student",
        subject: grade.subject?.name || "Unknown Subject",
        teacher: grade.teacher?.name || "Unknown Teacher",
        description: grade.description,
        createdAt: grade.createdAt,
      })),
      combinedRecentNotifications: allRecentNotifications.map(
        (notification) => ({
          _id: notification._id,
          title: notification.title,
          message: notification.message,
          sender: notification.sender?.name || notification.senderName || "System",
          priority: notification.priority,
          createdAt: notification.createdAt,
        }),
      ),
    });
  } catch (error) {
    console.error("Error getting students data for parent:", error.message);
    res.status(res.statusCode >= 400 ? res.statusCode : error.statusCode || 500);
    throw new Error(error.message || "Failed to get students data");
  }
});

// @desc    Get all students linked to a parent
// @route   GET /api/users/parent/:parentId/students
// @access  Private/Admin
const getStudentsByParent = asyncHandler(async (req, res) => {
  try {
    // Verify parent exists and belongs to admin's school
    const parent = await User.findOne({
      _id: req.params.parentId,
      role: "parent",
      schoolId: req.user.schoolId,
    });

    if (!parent) {
      res.status(404);
      throw new Error("Parent not found or not in your school");
    }

    // Get all students linked to this parent
    const students = await User.find({
      _id: { $in: parent.linkedStudentIds },
      role: "student",
      schoolId: req.user.schoolId,
    }).select("-password");

    res.json({
      parentId: parent._id,
      parentName: parent.name,
      studentsCount: students.length,
      students: students.map((student) => ({
        _id: student._id,
        name: student.name,
        email: student.email,
        mobilePhone: student.mobilePhone,
        personalEmail: student.personalEmail,
        active: student.active,
        createdAt: student.createdAt,
      })),
    });
  } catch (error) {
    console.error("Error getting students by parent:", error.message);
    res.status(error.statusCode || 500);
    throw new Error(error.message || "Failed to get students");
  }
});

// @desc    Unlink parent from student(s)
// @route   DELETE /api/users/parent/:parentId/students
// @access  Private/Admin
const unlinkParentFromStudents = asyncHandler(async (req, res) => {
  const { studentIds } = req.body; // Array of student IDs to unlink

  if (!studentIds || !Array.isArray(studentIds) || studentIds.length === 0) {
    res.status(400);
    throw new Error("Student IDs array is required");
  }

  try {
    // Verify parent exists and belongs to admin's school
    const parent = await User.findOne({
      _id: req.params.parentId,
      role: "parent",
      schoolId: req.user.schoolId,
    });

    if (!parent) {
      res.status(404);
      throw new Error("Parent not found or not in your school");
    }

    // Remove students from parent's linkedStudentIds
    parent.linkedStudentIds = parent.linkedStudentIds.filter(
      (id) => !studentIds.includes(id.toString()),
    );
    await parent.save();

    // Remove parent from students' parentIds arrays
    await User.updateMany(
      { _id: { $in: studentIds } },
      { $pull: { parentIds: parent._id } },
    );

    res.json({
      message: "Parent-student links removed successfully",
      parentId: parent._id,
      unlinkedStudentIds: studentIds,
      remainingLinkedStudents: parent.linkedStudentIds.length,
    });
  } catch (error) {
    console.error("Error unlinking parent from students:", error.message);
    res.status(error.statusCode || 500);
    throw new Error(error.message || "Failed to unlink parent from students");
  }
});

// @desc    Create user by admin (for admin panel user creation)
// @route   POST /api/users/admin/create
// @access  Private/Admin
const createUserByAdmin = asyncHandler(async (req, res) => {
  const {
    name,
    email,
    password,
    role,
    mobilePhone,
    personalEmail,
    emailCredentials,
    generatedPassword,
    createParentAccount,
    parentName,
    parentEmail,
    parentEmailCredentials,
  } = req.body;

  // Restrict roles school admin can create to prevent privilege escalation
  const allowedRoles = ["teacher", "student", "secretary", "parent"];
  if (req.user.role !== "superadmin" && !allowedRoles.includes(role)) {
    res.status(403);
    throw new Error("Not authorized to create this user role");
  }

  if (!name || !email || !password || !role) {
    res.status(400);
    throw new Error("Please provide name, email, password, and role");
  }

  const creatingParent = role === "student" && createParentAccount;
  const parentPassword = req.body.parentPassword || req.body.parentGeneratedPassword;
  if (creatingParent && (
    typeof parentName !== "string" || !parentName.trim() ||
    typeof parentEmail !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail) ||
    typeof parentPassword !== "string" || parentPassword.trim().length < 6
  )) {
    res.status(400);
    throw new Error("A parent name, valid email and password of at least 6 characters are required");
  }

  // Check if user already exists
  const userExists = await User.findOne({ email });
  if (userExists) {
    res.status(400);
    throw new Error("User already exists with this email");
  }

  try {
    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user data
    const userData = {
      name,
      email,
      password: hashedPassword,
      role,
      schoolId: req.user.schoolId,
      mobilePhone: mobilePhone || "",
      personalEmail: personalEmail || "",
      requirePasswordChange: !!generatedPassword,
      isFirstLogin: !!generatedPassword,
    };

    console.log("CREATE_USER_BY_ADMIN", "Creating user with data:", {
      ...userData,
      password: "[HIDDEN]",
    });

    // Create the user
    const user = await User.create(userData);

    // Send credentials email if requested
    if (emailCredentials && generatedPassword) {
      try {
        await sendCredentialsEmail({
          name: user.name,
          email: user.email,
          loginEmail: user.email,
          password: generatedPassword,
          role: user.role,
        });
      } catch (emailError) {
        console.error(
          "CREATE_USER_BY_ADMIN",
          `Failed to send credentials email:`,
          emailError.message,
        );
      }
    }

    // Create parent account if requested and user is a student
    let parentAccount = null;
    if (creatingParent) {
      try {
        const hashedParentPassword = await bcrypt.hash(parentPassword, 10);

        // Create parent account data
        const parentData = {
          name: parentName,
          email: parentEmail,
          password: hashedParentPassword,
          role: "parent",
          schoolId: req.user.schoolId,
          linkedStudentIds: [user._id],
          requirePasswordChange: true,
          isFirstLogin: true,
        };

        parentAccount = await User.create(parentData);

        // Update student with parent link
        await User.findByIdAndUpdate(user._id, {
          $push: { parentIds: parentAccount._id },
        });

        // Send parent credentials email if requested
        if (parentEmailCredentials) {
          try {
            await sendCredentialsEmail({
              name: parentAccount.name,
              email: parentAccount.email,
              loginEmail: parentAccount.email,
              password: parentPassword,
              role: "parent",
              studentName: user.name,
            });
          } catch (emailError) {
            console.error(
              "CREATE_USER_BY_ADMIN",
              `Failed to send parent credentials email:`,
              emailError.message,
            );
          }
        }
      } catch (parentError) {
        console.error(
          "CREATE_USER_BY_ADMIN",
          `Failed to create parent account:`,
          parentError.message,
        );
        // Don't fail the main user creation if parent creation fails
      }
    }

    // Prepare response
    const response = {
      success: true,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        schoolId: user.schoolId,
        mobilePhone: user.mobilePhone,
        personalEmail: user.personalEmail,
      },
    };

    if (parentAccount) {
      response.parentAccount = {
        _id: parentAccount._id,
        name: parentAccount.name,
        email: parentAccount.email,
        role: parentAccount.role,
      };
    }

    res.status(201).json(response);
  } catch (error) {
    console.error(
      "CREATE_USER_BY_ADMIN",
      `Error creating user:`,
      error.message,
    );
    res.status(500);
    throw new Error(`Failed to create user: ${error.message}`);
  }
});

// @desc    Get all admin users with user counts (SuperAdmin only)
// @route   GET /api/users/superadmin/school-owners
// @access  Private/SuperAdmin
const getSchoolOwnersWithUserCounts = asyncHandler(async (req, res) => {
  try {
    // Get all admin users
    const adminUsers = await User.find({ role: "admin" })
      .select("name email schoolId packType monthlyPrice active createdAt")
      .populate("schoolId", "name");

    // Get user counts for each admin's school
    const adminUsersWithCounts = await Promise.all(
      adminUsers.map(async (admin) => {
        let userCount = 0;
        if (admin.schoolId) {
          userCount = await User.countDocuments({
            schoolId: admin.schoolId._id,
            role: { $in: ["teacher", "student", "parent", "secretary"] },
          });
        }

        return {
          _id: admin._id,
          name: admin.name,
          email: admin.email,
          schoolName: admin.schoolId?.name || "No School Assigned",
          schoolId: admin.schoolId?._id,
          packType: admin.packType || "lite",
          monthlyPrice: admin.monthlyPrice || 0,
          active: admin.active,
          userCount,
          createdAt: admin.createdAt,
        };
      }),
    );

    res.json(adminUsersWithCounts);
  } catch (error) {
    console.error("[SUPERADMIN] Error getting school owners:", error.message);
    res.status(500);
    throw new Error("Failed to get school owners data");
  }
});

// @desc    Update admin pack and pricing (SuperAdmin only)
// @route   PUT /api/users/superadmin/admin-pack/:id
// @access  Private/SuperAdmin
const updateAdminPack = asyncHandler(async (req, res) => {
  try {
    const { packType, monthlyPrice } = req.body;
    const adminId = req.params.id;

    // Validate inputs
    if (!["lite", "pro"].includes(packType)) {
      res.status(400);
      throw new Error('Pack type must be either "lite" or "pro"');
    }

    if (typeof monthlyPrice !== "number" || monthlyPrice < 0) {
      res.status(400);
      throw new Error("Monthly price must be a non-negative number");
    }

    // Find and update admin user
    const adminUser = await User.findById(adminId);
    if (!adminUser) {
      res.status(404);
      throw new Error("Admin user not found");
    }

    if (adminUser.role !== "admin") {
      res.status(400);
      throw new Error("User is not an admin");
    }

    // Update pack information
    adminUser.packType = packType;
    adminUser.monthlyPrice = monthlyPrice;
    await adminUser.save();

    // Populate school information for response
    await adminUser.populate("schoolId", "name");

    const response = {
      _id: adminUser._id,
      name: adminUser.name,
      email: adminUser.email,
      schoolName: adminUser.schoolId?.name || "No School Assigned",
      packType: adminUser.packType,
      monthlyPrice: adminUser.monthlyPrice,
      active: adminUser.active,
    };

    res.json(response);
  } catch (error) {
    console.error("[SUPERADMIN] Error updating admin pack:", error.message);
    res.status(500);
    throw new Error(`Failed to update admin pack: ${error.message}`);
  }
});

// Export functions
module.exports = {
  loginUser,
  refreshToken,
  logoutUser,
  getMe,
  updateProfile,
  getUsers,
  getUserById,
  createUserByAdmin,
  updateUser,
  deleteUser,
  changePassword,
  createParentAccount,
  getParentsByStudent,
  getStudentsDataForParent,
  getStudentsByParent,
  unlinkParentFromStudents,
  generateToken,
  generateRefreshToken,
  forgotPasswordRequest,
  getSchoolOwnersWithUserCounts,
  updateAdminPack,
  getUsersByRole,
  getTeachers,
};
