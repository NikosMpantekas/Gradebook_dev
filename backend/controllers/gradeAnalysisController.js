const asyncHandler = require('../utils/asyncHandler');
const Grade = require('../models/gradeModel');
const User = require('../models/userModel');
const Class = require('../models/classModel');
const Subject = require('../models/subjectModel');

// @desc    Get student grade analysis for a specific period
// @route   GET /api/grades/student-period-analysis
// @access  Private (Admin: all students, Teacher: only shared students)
const getStudentPeriodAnalysis = asyncHandler(async (req, res) => {
  try {
    const { studentId, startDate, endDate } = req.query;
    
    console.log(`[GradeAnalysis] Request from ${req.user.role}:`, { 
      studentId, 
      startDate,
      endDate, 
      requesterId: req.user._id 
    });

    if (!studentId || !startDate || !endDate) {
      res.status(400);
      throw new Error('Student ID, start date, and end date are required');
    }

    // Verify student exists in caller's school and strip sensitive fields
    const studentQuery = { _id: studentId, role: 'student' };
    if (req.user.role !== 'superadmin') {
      studentQuery.schoolId = req.user.schoolId;
    }
    const student = await User.findOne(studentQuery).select('_id name email schoolId');
    if (!student) {
      res.status(404);
      throw new Error('Student not found');
    }

    // Check permission - admin can see all, teacher only their students
    let teacherSubjects = [];
    if (req.user.role === 'teacher') {
      // Check if teacher teaches this student (through classes) and get shared subjects
      const sharedClasses = await Class.find({
        teachers: req.user._id,
        students: studentId,
        schoolId: req.user.schoolId
      });

      if (sharedClasses.length === 0) {
        res.status(403);
        throw new Error('Access denied - you do not teach this student');
      }
      
      // Extract subjects that teacher teaches for this student
      teacherSubjects = sharedClasses.map(cls => cls.subject);
      console.log(`[GradeAnalysis] Teacher ${req.user._id} teaches subjects [${teacherSubjects.join(', ')}] to student ${studentId}`);
    }

    // Parse date range from query parameters
    const parsedStartDate = new Date(startDate);
    const parsedEndDate = new Date(endDate);
    
    // Validate dates
    if (isNaN(parsedStartDate.getTime()) || isNaN(parsedEndDate.getTime())) {
      res.status(400);
      throw new Error('Invalid date format. Please use YYYY-MM-DD format');
    }
    
    if (parsedStartDate > parsedEndDate) {
      res.status(400);
      throw new Error('Start date cannot be after end date');
    }
    
    // Ensure end date includes the full day (set to end of day)
    parsedEndDate.setHours(23, 59, 59, 999);

    console.log(`[GradeAnalysis] Date range:`, { startDate: parsedStartDate, endDate: parsedEndDate });

    const targetSchoolId = req.user.role === 'superadmin' ? student.schoolId : req.user.schoolId;

    // Get grades for student in the specified period
    // For teachers: only grades for subjects they teach to this student
    let gradeQuery = {
      student: studentId,
      schoolId: targetSchoolId,
      date: { $gte: parsedStartDate, $lte: parsedEndDate }
    };
    
    // Filter by teacher's subjects if not admin
    if (req.user.role === 'teacher' && teacherSubjects.length > 0) {
      const subjectObjects = await Subject.find({
        name: { $in: teacherSubjects },
        schoolId: targetSchoolId
      });
      const subjectIds = subjectObjects.map(s => s._id);
      gradeQuery.subject = { $in: subjectIds };
      console.log(`[GradeAnalysis] Filtering grades to teacher's subjects: [${teacherSubjects.join(', ')}]`);
    }
    
    const studentGrades = await Grade.find(gradeQuery)
    .populate('subject', 'name')
    .populate('teacher', 'name')
    .sort({ date: -1 });

    console.log(`[GradeAnalysis] Found ${studentGrades.length} grades for student`);

    if (studentGrades.length === 0) {
      return res.status(200).json({
        student: {
          _id: student._id,
          name: student.name,
          email: student.email
        },
        dateRange: { startDate: parsedStartDate, endDate: parsedEndDate },
        subjectAnalysis: {},
        totalGrades: 0,
        message: 'No grades found for the selected date range'
      });
    }

    // Group grades by subject
    const subjectGroups = {};
    studentGrades.forEach(grade => {
      const subjectName = grade.subject?.name || 'Unknown Subject';
      if (!subjectGroups[subjectName]) {
        subjectGroups[subjectName] = [];
      }
      subjectGroups[subjectName].push(grade);
    });

    // Calculate analysis for each subject
    const subjectIds = Object.values(subjectGroups).map(grades => grades[0].subject?._id).filter(Boolean);
    const averages = await Grade.aggregate([
      { $match: {
        schoolId: Grade.schema.path('schoolId').cast(targetSchoolId),
        subject: { $in: subjectIds },
        date: gradeQuery.date
      } },
      { $group: { _id: '$subject', average: { $avg: '$value' } } }
    ]);
    const averagesBySubject = new Map(averages.map(row => [String(row._id), row.average]));
    const subjectAnalysis = {};
    
    for (const [subjectName, grades] of Object.entries(subjectGroups)) {
      console.log(`[GradeAnalysis] Processing subject: ${subjectName} with ${grades.length} grades`);
      
      // Get subject ID for class average calculation
      const subjectId = grades[0].subject?._id;
      
      // Calculate student average for this subject
      const gradeValues = grades.map(g => g.value);
      const studentAverage = gradeValues.reduce((sum, val) => sum + val, 0) / gradeValues.length;

      // Calculate class average for this subject in the same period
      const classAverage = averagesBySubject.get(String(subjectId)) ?? 0;

      subjectAnalysis[subjectName] = {
        grades: grades.map(grade => ({
          value: grade.value,
          date: grade.date,
          description: grade.description,
          teacher: {
            name: grade.teacher?.name || 'Unknown'
          }
        })),
        studentAverage,
        classAverage,
        gradeCount: grades.length,
        highestGrade: Math.max(...gradeValues),
        lowestGrade: Math.min(...gradeValues)
      };

      console.log(`[GradeAnalysis] Subject ${subjectName}: student avg ${studentAverage.toFixed(2)}, class avg ${classAverage.toFixed(2)}`);
    }

    // Prepare response
    const response = {
      student: {
        _id: student._id,
        name: student.name,
        email: student.email
      },
      dateRange: { startDate: parsedStartDate, endDate: parsedEndDate },
      subjectAnalysis,
      totalGrades: studentGrades.length,
      summary: {
        subjectsCount: Object.keys(subjectAnalysis).length,
        overallAverage: Object.values(subjectAnalysis).reduce((sum, subject) => sum + subject.studentAverage, 0) / Object.keys(subjectAnalysis).length
      }
    };

    console.log(`[GradeAnalysis] Returning analysis for ${Object.keys(subjectAnalysis).length} subjects`);
    res.status(200).json(response);

  } catch (error) {
    console.error('[GradeAnalysis] Error in getStudentPeriodAnalysis:', error);
    if (res.statusCode >= 400) throw error;
    res.status(500);
    throw new Error('Error retrieving student grade analysis');
  }
});

module.exports = {
  getStudentPeriodAnalysis
};
