const asyncHandler = require('../utils/asyncHandler');
const School = require("../models/schoolModel");
const SchoolPermissions = require("../models/schoolPermissionsModel");
const mongoose = require("mongoose");


// @desc    Create a new school branch
// @route   POST /api/schools
// @access  Private/Admin
const createSchool = asyncHandler(async (req, res) => {
  const {
    name,
    address,
    phone,
    email,
    website,
    logo,
    schoolDomain,
    emailDomain,
    parentCluster,
    isClusterSchool,
    branchDescription,
  } = req.body;

  if (!name || !address) {
    res.status(400);
    throw new Error("Please provide school branch name and address");
  }

  // Prepare the school domain (brand name) - if not provided, derive from name
  const sanitizedSchoolDomain =
    schoolDomain || name.toLowerCase().replace(/\s+/g, "");

  // Set a default email domain if not provided
  const sanitizedEmailDomain = emailDomain || `${sanitizedSchoolDomain}.edu`;

  // Check if school branch already exists with this name
  const schoolExists = await School.findOne({ name });

  if (schoolExists) {
    res.status(400);
    throw new Error("School branch already exists with this name");
  }

  // Create the school branch
  const school = await School.create({
    name,
    address,
    phone,
    email,
    website,
    logo,
    schoolDomain: sanitizedSchoolDomain,
    emailDomain: sanitizedEmailDomain,
    parentCluster: parentCluster || null,
    isClusterSchool: isClusterSchool || false,
    branchDescription: branchDescription || "",
  });

  if (school) {
    res.status(201).json(school);
  } else {
    res.status(400);
    throw new Error("Invalid school data");
  }
});

// @desc    Get all schools/branches belonging to admin's domain
// @route   GET /api/schools
// @access  Private/Admin
const getSchools = asyncHandler(async (req, res) => {
  console.log("getSchools endpoint called");

  try {
    let schools = [];

    // Allow access for both req.user and req.school (handles both auth methods)
    if (!req.user && !req.school) {
      res.status(401);
      throw new Error("Not authorized to access school branches");
    }

    // Determine which schools to fetch based on user role
    if (req.user.role === "superadmin") {
      // Superadmin can see all schools
      console.log("Fetching all schools for superadmin");
      if (req.query.include === "features") {
        const [schools, permissions] = await Promise.all([
          School.find({}).select("name").lean(),
          SchoolPermissions.find({}).select("schoolId features.enableCalendar features.enableRatingSystem features.enablePayments")
        ]);
        const defaults = new SchoolPermissions().features;
        const bySchool = new Map(permissions.map(row => [String(row.schoolId), row.features]));
        return res.json(schools.map(school => {
          const features = bySchool.get(String(school._id)) ?? defaults;
          return { ...school, features: {
            enableCalendar: features.enableCalendar,
            enableRatingSystem: features.enableRatingSystem,
            enablePayments: features.enablePayments
          } };
        }));
      }
      schools = await School.find({});
    } else if (req.user.role === "admin") {
      // Get the admin's email domain to filter schools
      const adminEmailParts = req.user.email.split("@");
      if (adminEmailParts.length !== 2) {
        res.status(400);
        throw new Error("Invalid admin email format");
      }

      const adminDomain = adminEmailParts[1];
      console.log(`Filtering schools for admin with domain: ${adminDomain}`);

      // Find schools that match the admin's domain
      // This ensures admins only see schools belonging to their domain
      schools = await School.find({
        $or: [
          { emailDomain: adminDomain },
          { schoolDomain: adminDomain.split(".")[0] }, // Match domain without TLD
        ],
      });

      console.log(
        `Found ${schools.length} schools for admin domain: ${adminDomain}`,
      );
    } else if (
      req.user.role === "secretary" &&
      req.user.secretaryPermissions?.canManageSchools
    ) {
      // Secretary with school management permission - same filtering as admin
      const secretaryEmailParts = req.user.email.split("@");
      if (secretaryEmailParts.length !== 2) {
        res.status(400);
        throw new Error("Invalid secretary email format");
      }

      const secretaryDomain = secretaryEmailParts[1];
      console.log(
        `Filtering schools for secretary with domain: ${secretaryDomain}`,
      );

      schools = await School.find({
        $or: [
          { emailDomain: secretaryDomain },
          { schoolDomain: secretaryDomain.split(".")[0] },
        ],
      });
    } else if (req.school) {
      // In single-database architecture, just return the user's school
      console.log(`Fetching school with ID: ${req.school._id}`);

      // For a school-specific user, just return their own school
      const school = await School.findById(req.school._id);

      if (school) {
        schools = [school];
      }
    } else {
      // For other roles, return no schools
      console.log("User not authorized to view schools");
      schools = [];
    }

    console.log(`Retrieved ${schools.length} schools`);
    res.status(200).json(schools);
  } catch (error) {
    console.error("Error fetching schools:", error.message);
    res.status(500);
    throw new Error("Server error: " + error.message);
  }
});

// @desc    Get a specific school
// @route   GET /api/schools/:id
// @access  Private (scoped by role)
const getSchoolById = asyncHandler(async (req, res) => {
  const school = await School.findById(req.params.id);

  if (!school) {
    res.status(404);
    throw new Error("School not found");
  }

  // Superadmins can access any school
  if (req.user.role === "superadmin") {
    return res.status(200).json(school);
  }

  // All other roles can only access their own school
  if (
    !req.user.schoolId ||
    school._id.toString() !== req.user.schoolId.toString()
  ) {
    res.status(403);
    throw new Error("Not authorized to access this school");
  }

  res.status(200).json(school);
});

// @desc    Update a school
// @route   PUT /api/schools/:id
// @access  Private/Admin
const updateSchool = asyncHandler(async (req, res) => {
  if (!req.params.id || req.params.id === "undefined") {
    res.status(400);
    throw new Error("School ID is required");
  }

  const school = await School.findById(req.params.id);

  if (!school) {
    res.status(404);
    throw new Error("School not found");
  }

  // Superadmins can manage any school
  if (req.user.role !== "superadmin") {
    if (
      !req.user.schoolId ||
      school._id.toString() !== req.user.schoolId.toString()
    ) {
      res.status(403);
      throw new Error("Not authorized to manage this school");
    }
  }

  // Whitelist updateable fields
  const allowedUpdates = {
    ...(req.body.name !== undefined && { name: req.body.name }),
    ...(req.body.address !== undefined && { address: req.body.address }),
    ...(req.body.phone !== undefined && { phone: req.body.phone }),
    ...(req.body.email !== undefined && { email: req.body.email }),
    ...(req.body.website !== undefined && { website: req.body.website }),
    ...(req.body.logo !== undefined && { logo: req.body.logo }),
    ...(req.body.branchDescription !== undefined && { branchDescription: req.body.branchDescription }),
  };

  // Only superadmin can modify cluster or core tenancy configurations
  if (req.user.role === "superadmin") {
    if (req.body.active !== undefined) allowedUpdates.active = req.body.active;
    if (req.body.schoolDomain !== undefined) allowedUpdates.schoolDomain = req.body.schoolDomain;
    if (req.body.emailDomain !== undefined) allowedUpdates.emailDomain = req.body.emailDomain;
    if (req.body.isClusterSchool !== undefined) allowedUpdates.isClusterSchool = req.body.isClusterSchool;
    if (req.body.parentCluster !== undefined) allowedUpdates.parentCluster = req.body.parentCluster;
  }

  const updatedSchool = await School.findByIdAndUpdate(
    req.params.id,
    allowedUpdates,
    { returnDocument: 'after', runValidators: true },
  );

  res.status(200).json(updatedSchool);
});

// @desc    Delete a school
// @route   DELETE /api/schools/:id
// @access  Private/Admin
const deleteSchool = asyncHandler(async (req, res) => {
  if (!req.params.id || req.params.id === "undefined") {
    res.status(400);
    throw new Error("School ID is required");
  }

  const school = await School.findById(req.params.id);

  if (!school) {
    res.status(404);
    throw new Error("School not found");
  }

  if (req.user.role !== "superadmin") {
    if (
      !req.user.schoolId ||
      school._id.toString() !== req.user.schoolId.toString()
    ) {
      res.status(403);
      throw new Error("Not authorized to manage this school");
    }
  }

  await School.findByIdAndDelete(req.params.id);
  res.status(200).json({ message: "School branch removed" });
});

// @desc    Get multiple school branches/schools by IDs (consolidated batch route)
// @route   POST /api/schools/batch or /api/branches/batch
// @access  Private
const getSchoolsByIds = asyncHandler(async (req, res) => {
  try {
    const { branchIds, schoolIds } = req.body;
    const ids = branchIds || schoolIds;
    
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ message: "No IDs provided" });
    }
    
    const validIds = ids.filter(id => mongoose.Types.ObjectId.isValid(id));
    
    if (validIds.length === 0) {
      return res.json({ branches: [], schools: [] });
    }
    
    const query = { _id: { $in: validIds } };
    if (req.user.role !== "superadmin") {
      if (!req.user.schoolId) {
        return res.json({ branches: [], schools: [], branchMap: {}, schoolMap: {} });
      }
      const userSchool = await School.findById(req.user.schoolId)
        .select("_id parentCluster schoolDomain emailDomain")
        .lean();
      if (!userSchool) {
        return res.json({ branches: [], schools: [], branchMap: {}, schoolMap: {} });
      }
      const clusterRoot = userSchool.parentCluster || userSchool._id;
      const allowed = [{ _id: userSchool._id }, { parentCluster: clusterRoot }];
      if (userSchool.parentCluster) allowed.push({ _id: userSchool.parentCluster });
      if (userSchool.schoolDomain) allowed.push({ schoolDomain: userSchool.schoolDomain });
      if (userSchool.emailDomain) allowed.push({ emailDomain: userSchool.emailDomain });
      query.$or = allowed;
    }

    const schools = await School.find(query).select("_id name");
    
    const branchMap = {};
    schools.forEach(school => {
      branchMap[school._id.toString()] = {
        _id: school._id,
        name: school.name
      };
    });
    
    // Return both formats for compatibility
    res.json({
      branches: schools.map(s => ({ _id: s._id, name: s.name })),
      schools: schools.map(s => ({ _id: s._id, name: s.name })),
      branchMap,
      schoolMap: branchMap
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = {
  createSchool,
  getSchools,
  getSchoolById,
  updateSchool,
  deleteSchool,
  getSchoolsByIds,
};

