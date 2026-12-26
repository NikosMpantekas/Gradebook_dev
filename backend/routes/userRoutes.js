const express = require('express');
const router = express.Router();
const {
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
  forgotPasswordRequest,
  getSchoolOwnersWithUserCounts,
  updateAdminPack,
  getUsersByRole,
  getTeachers,
} = require('../controllers/userController');

const {
  linkParentToStudent,
  unlinkParentFromStudent,
  getAvailableParents,
  getStudentParents,
} = require('../controllers/parentController');
const { protect, admin, canManageUsers, superadmin } = require('../middleware/authMiddleware');
const { setSchoolContext } = require('../middleware/schoolIdMiddleware');

// Public routes
router.post('/login', loginUser);
router.post('/refresh-token', refreshToken);
router.post('/forgot-password', forgotPasswordRequest);
router.post('/logout', logoutUser);

// Protected routes - accessible to authenticated users
router.get('/me', protect, getMe);
router.get('/profile', protect, getMe); // GET profile uses same logic as /me
router.put('/profile', protect, updateProfile);
router.post('/change-password', protect, changePassword);
router.put('/push-notification-preference', protect, async (req, res) => {
  try {
    const { enabled } = req.body;
    if (typeof enabled !== 'boolean') {
      return res.status(400).json({
        success: false,
        message: 'enabled must be a boolean'
      });
    }
    const User = require('../models/userModel');
    
    console.log(`[PUSH_PREF] User ${req.user._id} updating push notification preference to:`, enabled);
    
    // Update user's push notification preference
    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      { pushNotificationEnabled: enabled },
      { returnDocument: 'after' }
    ).select('-password');
    
    if (!updatedUser) {
      return res.status(404).json({ message: 'User not found' });
    }
    
    console.log(`[PUSH_PREF] Successfully updated push preference for user ${req.user._id} to ${enabled}`);
    
    res.json({
      success: true,
      message: 'Push notification preference updated',
      pushNotificationEnabled: updatedUser.pushNotificationEnabled
    });
  } catch (error) {
    console.error('[PUSH_PREF] Error updating push notification preference:', error);
    res.status(500).json({ 
      success: false,
      message: 'Failed to update push notification preference' 
    });
  }
});

// Admin routes for user management
router.get('/', protect, admin, setSchoolContext, getUsers);
router.post('/admin/create', protect, admin, setSchoolContext, createUserByAdmin);
router.get('/teachers', protect, admin, setSchoolContext, getTeachers);
router.get('/role/:role', protect, admin, setSchoolContext, getUsersByRole);

// Route to get students - ADMIN ONLY (all students in school)
router.get('/students', protect, admin, async (req, res) => {
  try {
    const User = require('../models/userModel');
    
    // Admin can see all students in their school
    const query = { role: 'student', schoolId: req.user.schoolId };
    
    const students = await User.find(query)
      .select('name email _id role')
      .sort({ name: 1 });
    
    res.status(200).json(students);
  } catch (error) {
    console.error('[STUDENTS ENDPOINT] Error fetching students:', error);
    res.status(500).json({ message: 'Error fetching students', error: error.message });
  }
});

// Route to get teacher's students - TEACHER ONLY (students from their classes)
router.get('/teacher-students', protect, async (req, res) => {
  try {
    console.log('[TEACHER-STUDENTS ENDPOINT] GET /api/users/teacher-students called by:', req.user?.name, req.user?.role);
    
    // Only teachers can access this endpoint
    if (req.user.role !== 'teacher') {
      return res.status(403).json({ message: 'Access denied. Teachers only.' });
    }

    const User = require('../models/userModel');
    const Class = require('../models/classModel');
    
    // Get classes where this teacher teaches
    const teacherClasses = await Class.find({ 
      teachers: req.user._id,
      schoolId: req.user.schoolId 
    }).select('students');
    
    console.log(`[TEACHER-STUDENTS] Found ${teacherClasses.length} classes for teacher:`, req.user.name);
    
    // Get unique student IDs from all teacher's classes
    const studentIds = new Set();
    teacherClasses.forEach(classObj => {
      if (classObj.students && Array.isArray(classObj.students)) {
        classObj.students.forEach(studentId => {
          studentIds.add(studentId.toString());
        });
      }
    });
    
    console.log(`[TEACHER-STUDENTS] Found ${studentIds.size} unique student IDs`);
    
    // If no students found, return empty array
    if (studentIds.size === 0) {
      console.log(`[TEACHER-STUDENTS] No students found for teacher ${req.user.name}`);
      return res.status(200).json([]);
    }
    
    // Get student details for the IDs
    const students = await User.find({ 
      _id: { $in: Array.from(studentIds) },
      role: 'student',
      schoolId: req.user.schoolId 
    })
    .select('name email _id role')
    .sort({ name: 1 });
    
    console.log(`[TEACHER-STUDENTS] Returning ${students.length} students for teacher ${req.user.name}`);
    res.status(200).json(students);
    
  } catch (error) {
    console.error('[TEACHER-STUDENTS ENDPOINT] Error fetching teacher students:', error);
    res.status(500).json({ message: 'Error fetching teacher students', error: error.message });
  }
});

// IMPORTANT: Specific routes must come BEFORE parameterized routes
// Parent account management routes
router.post('/create-parent', protect, admin, createParentAccount);
router.get('/parent/students-data', protect, getStudentsDataForParent);

// New parent-student linking routes
router.post('/link-parent', protect, admin, linkParentToStudent);
router.post('/unlink-parent', protect, admin, unlinkParentFromStudent);
router.get('/available-parents', protect, admin, getAvailableParents);

// Routes with student parameter
router.get('/student/:studentId/parents', protect, admin, getParentsByStudent);
router.get('/student/:id/parents', protect, admin, getStudentParents);

// Routes with parent parameter
router.get('/parent/:parentId/students', protect, admin, getStudentsByParent);
router.delete('/parent/:parentId/students', protect, admin, unlinkParentFromStudents);

// SuperAdmin routes for pack management
router.get('/superadmin/school-owners', protect, superadmin, getSchoolOwnersWithUserCounts);
router.put('/superadmin/admin-pack/:id', protect, superadmin, updateAdminPack);

// Generic parameterized routes (MUST BE LAST)
router.get('/:id', protect, getUserById);
router.put('/:id', protect, canManageUsers, updateUser);
router.delete('/:id', protect, admin, deleteUser);

module.exports = router;
