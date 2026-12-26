const asyncHandler = require('../utils/asyncHandler');
const Class = require('../models/classModel');
const Subject = require('../models/subjectModel');
const User = require('../models/userModel');
const mongoose = require('mongoose');

const extractObjectIds = (items) => {
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  for (const item of items) {
    const raw = typeof item === 'string' ? item : item?._id?.toString();
    if (raw && mongoose.Types.ObjectId.isValid(raw)) {
      seen.add(raw);
    }
  }
  return [...seen];
};

const filterSchoolUsers = async (items, role, schoolId) => {
  const ids = extractObjectIds(items);
  if (ids.length === 0) return [];
  const users = await User.find({ _id: { $in: ids }, role, schoolId }).select('_id').lean();
  return users.map((u) => u._id);
};

// @desc    Create a new class
// @route   POST /api/classes
// @access  Private (Admin only)
const createClass = asyncHandler(async (req, res) => {
  console.log('Create class request body:', JSON.stringify(req.body, null, 2));
  
  const { 
    name, 
    subject, subjectName, 
    direction, directionName, 
    schoolBranch, schoolId, 
    description, 
    students, 
    teachers,
    schedule 
  } = req.body;
  
  // Map frontend field names to backend expected names
  const classSubject = subject || subjectName;
  const classDirection = direction || directionName;
  const classSchoolBranch = schoolBranch || schoolId;
  // Use subject as name if name not provided
  const className = name || classSubject;

  console.log('Mapped class fields:', {
    name: className,
    subject: classSubject,
    direction: classDirection,
    schoolBranch: classSchoolBranch
  });
  
  // Basic validation with mapped field names
  if (!className || !classSubject || !classDirection || !classSchoolBranch) {
    res.status(400);
    throw new Error('Please provide all required fields');
  }

  // Verify schedule format if provided
  if (schedule) {
    if (!Array.isArray(schedule)) {
      res.status(400);
      throw new Error('Schedule must be an array of time slots');
    }
    
    // Validate each schedule item
    for (const slot of schedule) {
      if (!slot.day || !slot.startTime || !slot.endTime) {
        res.status(400);
        throw new Error('Each schedule item must have day, startTime and endTime');
      }
    }
  }

  // Check if a class with the same name already exists in this school
  const classExists = await Class.findOne({ 
    name, 
    schoolId: req.user.schoolId 
  });

  if (classExists) {
    res.status(400);
    throw new Error('A class with this name already exists');
  }

  // Resolve only valid students and teachers belonging to this school
  const processedStudents = await filterSchoolUsers(students, 'student', req.user.schoolId);
  const processedTeachers = await filterSchoolUsers(teachers, 'teacher', req.user.schoolId);

  // Handle Subject document - find existing or create new one
  console.log('Checking if Subject exists for:', classSubject);
  
  let subjectDoc = await Subject.findOne({
    name: classSubject,
    schoolId: req.user.schoolId
  });

  if (!subjectDoc) {
    try {
      subjectDoc = await Subject.create({
        name: classSubject,
        description: `Auto-created subject for ${classSubject}`,
        schoolId: req.user.schoolId,
        teachers: processedTeachers || [], // Link teachers to the subject
        directions: []
      });
      
      console.log('Successfully created Subject document:', subjectDoc._id);
    } catch (subjectError) {
      console.error('Error creating Subject document:', subjectError.message);
      // If subject creation fails due to race condition (another class created the same subject simultaneously)
      if (subjectError.code === 11000) {
        console.log('Duplicate subject detected (race condition), finding existing subject...');
        subjectDoc = await Subject.findOne({
          name: classSubject,
          schoolId: req.user.schoolId
        });
        if (!subjectDoc) {
          console.error('Could not find or create subject document after race condition');
          res.status(500);
          throw new Error('Error handling subject creation due to race condition');
        }
        console.log('Found existing Subject document after race condition:', subjectDoc._id);
      } else {
        console.error('Unexpected error creating subject:', subjectError);
        res.status(500);
        throw new Error('Error creating subject: ' + subjectError.message);
      }
    }
  } else {
    console.log('Found existing Subject document:', subjectDoc._id);
  }
  
  // Update existing subject with any new teachers that aren't already included
  if (subjectDoc && processedTeachers && processedTeachers.length > 0) {
    let subjectUpdated = false;
    for (const teacherId of processedTeachers) {
      if (!subjectDoc.teachers.includes(teacherId)) {
        subjectDoc.teachers.push(teacherId);
        subjectUpdated = true;
      }
    }
    
    if (subjectUpdated) {
      try {
        await subjectDoc.save();
        console.log('Updated existing Subject with new teachers');
      } catch (updateError) {
        console.error('Error updating subject with new teachers:', updateError.message);
        // Don't fail class creation if subject update fails
      }
    }
  }
  
  console.log('Creating class with schoolId:', req.user.schoolId);
  console.log('Class creation data:', {
    name: className,
    schoolId: req.user.schoolId,
    subject: classSubject,
    direction: classDirection,
    schoolBranch: classSchoolBranch,
  });
  
  // Create the class with the current school ID and mapped field names
  const newClass = await Class.create({
    name: className,
    schoolId: req.user.schoolId,
    subject: classSubject,
    direction: classDirection,
    schoolBranch: classSchoolBranch,
    description: description || '',
    students: processedStudents,
    teachers: processedTeachers,
    schedule: schedule || [],
  });

  if (newClass) {
    console.log('Class created successfully:', newClass._id);
    console.log('Created class details:', JSON.stringify(newClass, null, 2));
    res.status(201).json(newClass);
  } else {
    res.status(400);
    throw new Error('Invalid class data');
  }
});

// @desc    Get all classes for a school
// @route   GET /api/classes
// @access  Private (Admin and Teachers)
const getClasses = asyncHandler(async (req, res) => {
  const userSchoolId = req.user.schoolId;

  console.log('[getClasses] user:', req.user._id, 'role:', req.user.role, 'schoolId:', userSchoolId);

  if (!userSchoolId) {
    console.error('[getClasses] schoolId missing from user object - cannot safely fetch classes');
    res.status(400);
    throw new Error('School context is missing. Please re-login.');
  }

  // Strict schoolId filter — always scoped to the requesting user's school
  const query = { schoolId: userSchoolId };

  // Optional filters from query params
  const { subject, direction, schoolBranch, teacher, student } = req.query;
  const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  if (typeof subject === 'string' && subject) query.subject = { $regex: escapeRegex(subject), $options: 'i' };
  if (typeof direction === 'string' && direction) query.direction = { $regex: escapeRegex(direction), $options: 'i' };
  if (typeof schoolBranch === 'string' && schoolBranch) query.schoolBranch = { $regex: escapeRegex(schoolBranch), $options: 'i' };
  if (typeof teacher === 'string' && mongoose.Types.ObjectId.isValid(teacher)) {
    query.teachers = new mongoose.Types.ObjectId(teacher);
  }
  if (typeof student === 'string' && mongoose.Types.ObjectId.isValid(student)) {
    query.students = new mongoose.Types.ObjectId(student);
  }

  // Enforce role scope last so query params cannot override access bounds
  if (req.user.role === 'teacher') {
    query.teachers = req.user._id;
  } else if (req.user.role === 'student') {
    query.students = req.user._id;
  } else if (req.user.role === 'parent') {
    query.students = { $in: req.user.linkedStudentIds || [] };
  }

  console.log('[getClasses] query filter:', JSON.stringify(query));

  const classes = await Class.find(query)
    .populate('students', 'name email')
    .populate('teachers', 'name email')
    .sort({ name: 1 });

  console.log(`[getClasses] Found ${classes.length} classes for school ${userSchoolId}`);

  res.status(200).json(classes);
});

// @desc    Get a single class by ID
// @route   GET /api/classes/:id
// @access  Private
const getClassById = asyncHandler(async (req, res) => {
  const classItem = await Class.findOne({ 
    _id: req.params.id,
    schoolId: req.user.schoolId
  })
    .populate('students', 'name email')
    .populate('teachers', 'name email');

  if (!classItem) {
    res.status(404);
    throw new Error('Class not found');
  }

  // Teachers can only access classes they are assigned to
  if (req.user.role === 'teacher' && !classItem.teachers.some(t => t._id.equals(req.user._id))) {
    res.status(403);
    throw new Error('Not authorized to access this class');
  }

  // Students can only access classes they are enrolled in
  if (req.user.role === 'student' && !classItem.students.some(s => s._id.equals(req.user._id))) {
    res.status(403);
    throw new Error('Not authorized to access this class');
  }

  res.status(200).json(classItem);
});

// @desc    Update a class
// @route   PUT /api/classes/:id
// @access  Private (Admin only)
const updateClass = asyncHandler(async (req, res) => {
  const classItem = await Class.findOne({
    _id: req.params.id,
    schoolId: req.user.schoolId
  });

  if (!classItem) {
    res.status(404);
    throw new Error('Class not found');
  }

  const updates = {};
  const allowedFields = [
    'name',
    'subject',
    'direction',
    'schoolBranch',
    'description',
    'schedule',
    'schedulingConfig',
    'active',
  ];

  for (const field of allowedFields) {
    if (req.body[field] !== undefined) {
      updates[field] = req.body[field];
    }
  }
  if (updates.subject === undefined && req.body.subjectName !== undefined) {
    updates.subject = req.body.subjectName;
  }
  if (updates.direction === undefined && req.body.directionName !== undefined) {
    updates.direction = req.body.directionName;
  }
  if (req.body.students !== undefined) {
    updates.students = await filterSchoolUsers(req.body.students, 'student', req.user.schoolId);
  }
  if (req.body.teachers !== undefined) {
    updates.teachers = await filterSchoolUsers(req.body.teachers, 'teacher', req.user.schoolId);
  }

  // Update with whitelisted fields only
  const updatedClass = await Class.findByIdAndUpdate(
    req.params.id,
    { $set: updates },
    { returnDocument: 'after', runValidators: true }
  )
    .populate('students', 'name email')
    .populate('teachers', 'name email');

  res.status(200).json(updatedClass);
});

// @desc    Delete a class
// @route   DELETE /api/classes/:id
// @access  Private (Admin only)
const deleteClass = asyncHandler(async (req, res) => {
  const classItem = await Class.findOne({
    _id: req.params.id,
    schoolId: req.user.schoolId
  });

  if (!classItem) {
    res.status(404);
    throw new Error('Class not found');
  }

  await Class.deleteOne({ _id: classItem._id });
  
  res.status(200).json({ message: 'Class removed successfully' });
});

// @desc    Get all unique subjects, directions, and school branches
// @route   GET /api/classes/categories
// @access  Private
const getClassCategories = asyncHandler(async (req, res) => {
  // Use aggregation to get all unique values
  const schoolId = req.user.schoolId;
  
  const subjects = await Class.aggregate([
    { $match: { schoolId: new mongoose.Types.ObjectId(schoolId) } },
    { $group: { _id: '$subject' } },
    { $sort: { _id: 1 } }
  ]);
  
  const directions = await Class.aggregate([
    { $match: { schoolId: new mongoose.Types.ObjectId(schoolId) } },
    { $group: { _id: '$direction' } },
    { $sort: { _id: 1 } }
  ]);
  
  const schoolBranches = await Class.aggregate([
    { $match: { schoolId: new mongoose.Types.ObjectId(schoolId) } },
    { $group: { _id: '$schoolBranch' } },
    { $sort: { _id: 1 } }
  ]);
  
  res.status(200).json({
    subjects: subjects.map(s => s._id),
    directions: directions.map(d => d._id),
    schoolBranches: schoolBranches.map(b => b._id)
  });
});

// @desc    Add students to a class
// @route   PUT /api/classes/:id/students
// @access  Private (Admin only)
const addStudentsToClass = asyncHandler(async (req, res) => {
  const { students } = req.body;
  
  if (!students || !Array.isArray(students)) {
    res.status(400);
    throw new Error('Please provide a list of student IDs');
  }

  const classItem = await Class.findOne({
    _id: req.params.id,
    schoolId: req.user.schoolId
  });

  if (!classItem) {
    res.status(404);
    throw new Error('Class not found');
  }

  const validStudents = await filterSchoolUsers(students, 'student', req.user.schoolId);

  // Add same-school students that aren't already in the class
  for (const studentId of validStudents) {
    if (!classItem.students.some((id) => id.equals(studentId))) {
      classItem.students.push(studentId);
    }
  }

  await classItem.save();
  
  // Return updated class with populated student data
  const updatedClass = await Class.findById(classItem._id)
    .populate('students', 'name email')
    .populate('teachers', 'name email');

  res.status(200).json(updatedClass);
});

// @desc    Remove students from a class
// @route   DELETE /api/classes/:id/students
// @access  Private (Admin only)
const removeStudentsFromClass = asyncHandler(async (req, res) => {
  const { students } = req.body;
  
  if (!students || !Array.isArray(students)) {
    res.status(400);
    throw new Error('Please provide a list of student IDs');
  }

  const classItem = await Class.findOne({
    _id: req.params.id,
    schoolId: req.user.schoolId
  });

  if (!classItem) {
    res.status(404);
    throw new Error('Class not found');
  }

  // Remove specified students
  classItem.students = classItem.students.filter(
    studentId => !students.includes(studentId.toString())
  );

  await classItem.save();
  
  // Return updated class with populated student data
  const updatedClass = await Class.findById(classItem._id)
    .populate('students', 'name email')
    .populate('teachers', 'name email');

  res.status(200).json(updatedClass);
});

// @desc    Add teachers to a class
// @route   PUT /api/classes/:id/teachers
// @access  Private (Admin only)
const addTeachersToClass = asyncHandler(async (req, res) => {
  const { teachers } = req.body;
  
  if (!teachers || !Array.isArray(teachers)) {
    res.status(400);
    throw new Error('Please provide a list of teacher IDs');
  }

  const classItem = await Class.findOne({
    _id: req.params.id,
    schoolId: req.user.schoolId
  });

  if (!classItem) {
    res.status(404);
    throw new Error('Class not found');
  }

  const validTeachers = await filterSchoolUsers(teachers, 'teacher', req.user.schoolId);

  // Add same-school teachers that aren't already in the class
  for (const teacherId of validTeachers) {
    if (!classItem.teachers.some((id) => id.equals(teacherId))) {
      classItem.teachers.push(teacherId);
    }
  }

  await classItem.save();
  
  // Return updated class with populated teacher data
  const updatedClass = await Class.findById(classItem._id)
    .populate('students', 'name email')
    .populate('teachers', 'name email');

  res.status(200).json(updatedClass);
});

// @desc    Remove teachers from a class
// @route   DELETE /api/classes/:id/teachers
// @access  Private (Admin only)
const removeTeachersFromClass = asyncHandler(async (req, res) => {
  const { teachers } = req.body;
  
  if (!teachers || !Array.isArray(teachers)) {
    res.status(400);
    throw new Error('Please provide a list of teacher IDs');
  }

  const classItem = await Class.findOne({
    _id: req.params.id,
    schoolId: req.user.schoolId
  });

  if (!classItem) {
    res.status(404);
    throw new Error('Class not found');
  }

  // Remove specified teachers
  classItem.teachers = classItem.teachers.filter(
    teacherId => !teachers.includes(teacherId.toString())
  );

  await classItem.save();
  
  // Return updated class with populated teacher data
  const updatedClass = await Class.findById(classItem._id)
    .populate('students', 'name email')
    .populate('teachers', 'name email');

  res.status(200).json(updatedClass);
});

// @desc    Get classes taught by the authenticated teacher
// @route   GET /api/classes/my-teaching-classes
// @access  Private (Teacher)
const getMyTeachingClasses = asyncHandler(async (req, res) => {
  try {
    console.log('[MY-TEACHING-CLASSES] Getting classes for teacher ID:', req.user._id);
    console.log('[MY-TEACHING-CLASSES] Teacher school ID:', req.user.schoolId);
    
    // Find all classes where the authenticated teacher is assigned
    const teachingClasses = await Class.find({
      schoolId: req.user.schoolId,
      teachers: { $in: [req.user._id] }
    })
    .populate('students', 'name email')
    .populate('teachers', 'name email')
    .populate('subject', 'name')
    .populate('direction', 'name')
    .populate('schoolBranch', 'name')
    .sort({ name: 1 });
    
    console.log('[MY-TEACHING-CLASSES] Found', teachingClasses.length, 'classes for teacher');
    console.log('[MY-TEACHING-CLASSES] Classes:', teachingClasses.map(c => ({ id: c._id, name: c.name, subject: c.subject?.name })));
    
    res.status(200).json(teachingClasses);
  } catch (error) {
    console.error('[MY-TEACHING-CLASSES] Error:', error.message);
    console.error('[MY-TEACHING-CLASSES] Stack:', error.stack);
    res.status(500);
    throw new Error('Error retrieving teaching classes');
  }
});

// @desc    Get classes for current student
// @route   GET /api/classes/my-classes
// @access  Private (Student)
const getMyClasses = asyncHandler(async (req, res) => {
  console.log('[CLASS CONTROLLER] Getting classes for student:', req.user._id);
  
  try {
    // Find all classes where the current user is a student
    const classes = await Class.find({
      students: req.user._id,
      schoolId: req.user.schoolId
    })
    .populate('teachers', 'name email')
    .lean();
    
    console.log(`[CLASS CONTROLLER] Found ${classes.length} classes for student ${req.user.name}`);
    
    res.json(classes);
  } catch (error) {
    console.error('[CLASS CONTROLLER] Error getting student classes:', error);
    res.status(500);
    throw new Error(`Failed to retrieve classes: ${error.message}`);
  }
});

// @desc    Get all students in a class
// @route   GET /api/classes/:id/students
// @access  Private (Admin and Teachers)
const getStudentsInClass = asyncHandler(async (req, res) => {
  if (!['admin', 'superadmin', 'secretary', 'teacher'].includes(req.user.role)) {
    res.status(403);
    throw new Error('Not authorized to view class students');
  }

  const classItem = await Class.findOne({
    _id: req.params.id,
    schoolId: req.user.schoolId
  }).populate('students', 'name email active');

  if (!classItem) {
    res.status(404);
    throw new Error('Class not found');
  }

  if (req.user.role === 'teacher' && !classItem.teachers.some((t) => t.equals(req.user._id))) {
    res.status(403);
    throw new Error('Not authorized to view students in this class');
  }

  res.status(200).json(classItem.students);
});

module.exports = {
  createClass,
  getClasses,
  getClassById,
  updateClass,
  deleteClass,
  getClassCategories,
  getStudentsInClass,
  addStudentsToClass,
  removeStudentsFromClass,
  addTeachersToClass,
  removeTeachersFromClass,
  getMyTeachingClasses,
  getMyClasses
};
