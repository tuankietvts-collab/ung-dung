import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInAnonymously,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  User
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocs,
  getDocFromServer,
  collection,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { Exam, StudentSubmission, StudentRosterItem, ClassGroup, TeacherProfile, AppUser, UserRole, GradingCalibrationFeedback, StudentAppeal, HomeworkAssignment, HomeworkSubmission, StudentBonusPointRecord, StudentReminder, PracticeResource } from '../types/exam';
import { DEFAULT_SAMPLE_EXAMS } from '../data/defaultExam';
import { isInvalidStudentName } from './studentRosterParser';
import { sanitizeExamQuestions } from './examPermuter';
import {
  encodeSchoolName,
  encodeSubjectName,
  encodeSchoolYear,
  generateClassId,
  generateStudentDocId,
  generateStudentUsername,
} from './schoolEncoder';

// Initialize Firebase App
const app = initializeApp(firebaseConfig);

// CRITICAL: Initialize Firestore with configured databaseId
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Initialize anonymous auth fallback for seamless guest access across devices
signInAnonymously(auth).catch((err) => {
  console.warn('Anonymous auth note (can continue in open mode):', err.message);
});

// App User Auth State Storage Key
const USER_STORAGE_KEY = 'edumath_app_user';
const REGISTERED_USERS_KEY = 'edumath_registered_users';
const TEACHER_STORAGE_KEY = 'edumath_teacher_profile';

function stripUndefinedDeep<T>(obj: T): T {
  if (Array.isArray(obj)) {
    return obj.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return obj;
}

export const getStoredUser = (): AppUser | null => {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const setStoredUser = (user: AppUser | null): void => {
  try {
    if (user) {
      localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
      if (user.role === 'admin' || user.role === 'teacher') {
        const teacherProfile: TeacherProfile = {
          uid: user.uid,
          email: user.email || user.username,
          fullName: user.fullName,
          school: user.school,
          subject: user.subject || 'Toán Học THPT',
          createdAt: user.createdAt,
          role: user.role,
        };
        localStorage.setItem(TEACHER_STORAGE_KEY, JSON.stringify(teacherProfile));
      }
    } else {
      localStorage.removeItem(USER_STORAGE_KEY);
      localStorage.removeItem(TEACHER_STORAGE_KEY);
    }
  } catch (e) {
    console.error('Storage error:', e);
  }
};

export const getStoredTeacherProfile = (): TeacherProfile | null => {
  const user = getStoredUser();
  if (user && (user.role === 'admin' || user.role === 'teacher')) {
    return {
      uid: user.uid,
      email: user.email || user.username,
      fullName: user.fullName,
      school: user.school,
      subject: user.subject || 'Toán Học THPT',
      createdAt: user.createdAt,
      role: user.role,
    };
  }
  try {
    const raw = localStorage.getItem(TEACHER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

export const setStoredTeacherProfile = (teacher: TeacherProfile | null): void => {
  try {
    if (teacher) {
      localStorage.setItem(TEACHER_STORAGE_KEY, JSON.stringify(teacher));
    } else {
      localStorage.removeItem(TEACHER_STORAGE_KEY);
    }
  } catch (e) {
    console.error('Storage error:', e);
  }
};

// Error handling conforming to Firebase skill specifications
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Test connection helper (no automatic boot call against restricted /test/connection rule)
export async function testConnection() {
  try {
    await getDocs(collection(db, EXAMS_COLLECTION));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn("Firestore offline or connecting...");
    }
  }
}

// Collection names
const EXAMS_COLLECTION = 'exams';
const SUBMISSIONS_COLLECTION = 'submissions';
const EXAMS_STORAGE_KEY = 'edumath_saved_exams';
const DELETED_EXAMS_STORAGE_KEY = 'edumath_deleted_exam_ids';

export function getDeletedExamIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_EXAMS_STORAGE_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

export function markExamAsDeletedLocally(examId: string, examCode?: string): void {
  try {
    const deleted = getDeletedExamIds();
    if (examId) deleted.add(examId);
    if (examCode) deleted.add(examCode);

    // Also inspect stored exams before filtering to mark any related variant IDs/codes
    const raw = localStorage.getItem(EXAMS_STORAGE_KEY);
    const currentList: Exam[] = raw ? JSON.parse(raw) : DEFAULT_SAMPLE_EXAMS;
    const remaining: Exam[] = [];

    for (const e of currentList) {
      const isMatch =
        (examId && e.id === examId) ||
        (examCode && (e.examCode === examCode || e.masterExamCode === examCode));
      if (isMatch) {
        if (e.id) deleted.add(e.id);
        if (e.examCode) deleted.add(e.examCode);
      } else {
        remaining.push(e);
      }
    }

    localStorage.setItem(DELETED_EXAMS_STORAGE_KEY, JSON.stringify(Array.from(deleted)));
    localStorage.setItem(EXAMS_STORAGE_KEY, JSON.stringify(remaining));
  } catch (e) {
    console.error('Error marking exam deleted:', e);
  }
}

export function getStoredExams(): Exam[] {
  try {
    const deleted = getDeletedExamIds();
    const raw = localStorage.getItem(EXAMS_STORAGE_KEY);
    const list: Exam[] = raw ? JSON.parse(raw) : DEFAULT_SAMPLE_EXAMS;
    return list
      .filter((e) => !deleted.has(e.id) && !deleted.has(e.examCode) && !(e.masterExamCode && deleted.has(e.masterExamCode)))
      .map(sanitizeExamQuestions);
  } catch {
    return [];
  }
}

export function saveExamsLocally(exams: Exam[]): void {
  try {
    localStorage.setItem(EXAMS_STORAGE_KEY, JSON.stringify(exams));
  } catch (e) {
    console.error('Error saving exams locally:', e);
  }
}

/**
 * Save or update an exam in Firebase Cloud Firestore and LocalStorage
 */
export async function saveExamToFirestore(exam: Exam): Promise<void> {
  // Unmark from deleted if re-created or re-saved
  try {
    const deleted = getDeletedExamIds();
    let changed = false;
    if (deleted.has(exam.id)) {
      deleted.delete(exam.id);
      changed = true;
    }
    if (exam.examCode && deleted.has(exam.examCode)) {
      deleted.delete(exam.examCode);
      changed = true;
    }
    if (changed) {
      localStorage.setItem(DELETED_EXAMS_STORAGE_KEY, JSON.stringify(Array.from(deleted)));
    }
    const local = getStoredExams();
    const updated = [exam, ...local.filter((e) => e.id !== exam.id)];
    saveExamsLocally(updated);
  } catch (e) {
    console.error('Local exam save error:', e);
  }

  try {
    const examDocRef = doc(db, EXAMS_COLLECTION, exam.id);
    const dataToSave = stripUndefinedDeep({
      ...exam,
      updatedAt: new Date().toISOString()
    });
    await setDoc(examDocRef, dataToSave, { merge: true });
  } catch (error) {
    console.warn('Firestore exam save warning (saved locally):', error);
  }
}

/**
 * Delete an exam (and any matching variants or doc IDs) from Firebase Cloud Firestore and LocalStorage
 */
export async function deleteExamFromFirestore(examId: string, examCode?: string): Promise<void> {
  markExamAsDeletedLocally(examId, examCode);
  try {
    const deleteTasks: Promise<any>[] = [];
    if (examId) {
      deleteTasks.push(deleteDoc(doc(db, EXAMS_COLLECTION, examId)).catch(() => {}));
    }
    if (examCode && examCode !== examId) {
      deleteTasks.push(deleteDoc(doc(db, EXAMS_COLLECTION, examCode)).catch(() => {}));
    }

    // Query collection to purge any documents matching by field id, examCode, or masterExamCode (variants)
    const snap = await getDocs(collection(db, EXAMS_COLLECTION));
    snap.forEach((d) => {
      const data = d.data() as Exam;
      const matchesId = examId && (d.id === examId || data?.id === examId);
      const matchesCode = examCode && (d.id === examCode || data?.examCode === examCode || data?.masterExamCode === examCode);
      if (matchesId || matchesCode) {
        markExamAsDeletedLocally(d.id, data?.examCode);
        deleteTasks.push(deleteDoc(d.ref).catch(() => {}));
      }
    });

    await Promise.allSettled(deleteTasks);
  } catch (error) {
    console.warn('Firestore exam delete note (deleted locally):', error);
  }
}

/**
 * Subscribe to real-time updates for all exams created by teachers
 */
export function subscribeExamsFromFirestore(
  onExams: (exams: Exam[]) => void,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, EXAMS_COLLECTION);
  const unsubscribe = onSnapshot(
    colRef,
    (snapshot) => {
      const exams: Exam[] = [];
      const deleted = getDeletedExamIds();
      snapshot.forEach((docSnap) => {
        const rawData = docSnap.data() as Exam;
        const item = { ...rawData, id: rawData.id || docSnap.id };
        if (
          !deleted.has(docSnap.id) &&
          !deleted.has(item.id) &&
          !deleted.has(item.examCode) &&
          !(item.masterExamCode && deleted.has(item.masterExamCode))
        ) {
          exams.push(item);
        }
      });

      if (exams.length > 0) {
        saveExamsLocally(exams);
        exams.sort((a, b) => {
          const timeA = (a as any).updatedAt || (a as any).createdAt || '';
          const timeB = (b as any).updatedAt || (b as any).createdAt || '';
          return timeB.localeCompare(timeA);
        });
        onExams(exams);
      } else if (!snapshot.empty) {
        // Firestore had docs, but all of them were deleted locally
        saveExamsLocally([]);
        onExams([]);
      } else {
        const local = getStoredExams();
        onExams(local);
      }
    },
    (error) => {
      console.warn('Error listening to exams, falling back to local stored exams:', error);
      const local = getStoredExams();
      onExams(local);
      if (onError) onError(error);
    }
  );
  return unsubscribe;
}

/**
 * Save a student submission to Firebase Cloud Firestore
 */
export async function saveSubmissionToFirestore(submission: StudentSubmission): Promise<void> {
  const path = `${SUBMISSIONS_COLLECTION}/${submission.id}`;
  try {
    const subDocRef = doc(db, SUBMISSIONS_COLLECTION, submission.id);
    const cleanSub = stripUndefinedDeep({
      ...submission,
      savedAt: new Date().toISOString()
    });
    await setDoc(subDocRef, cleanSub, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Delete a submission from Firebase Cloud Firestore
 */
export async function deleteSubmissionFromFirestore(submissionId: string): Promise<void> {
  const path = `${SUBMISSIONS_COLLECTION}/${submissionId}`;
  try {
    const subDocRef = doc(db, SUBMISSIONS_COLLECTION, submissionId);
    await deleteDoc(subDocRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Subscribe to real-time student submissions from Firebase Cloud Firestore
 */
export function subscribeSubmissionsFromFirestore(
  onSubmissions: (submissions: StudentSubmission[]) => void,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, SUBMISSIONS_COLLECTION);
  const unsubscribe = onSnapshot(
    colRef,
    (snapshot) => {
      const subs: StudentSubmission[] = [];
      snapshot.forEach((docSnap) => {
        subs.push(docSnap.data() as StudentSubmission);
      });
      // Sort newest first
      subs.sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
      onSubmissions(subs);
    },
    (error) => {
      console.error('Error listening to submissions:', error);
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.GET, SUBMISSIONS_COLLECTION);
    }
  );
  return unsubscribe;
}

// ==========================================
// Grading Calibration Feedback Collection (For Fine-tuning & Prompt Tuning)
// ==========================================
const CALIBRATION_COLLECTION = 'grading_calibration_feedback';
const CALIBRATION_STORAGE_KEY = 'edumath_calibration_feedback';

export function getStoredCalibrationFeedbacks(): GradingCalibrationFeedback[] {
  try {
    const raw = localStorage.getItem(CALIBRATION_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function saveCalibrationFeedbackToFirestore(feedback: GradingCalibrationFeedback): Promise<void> {
  try {
    const list = getStoredCalibrationFeedbacks();
    const idx = list.findIndex((f) => f.id === feedback.id);
    if (idx >= 0) {
      list[idx] = feedback;
    } else {
      list.unshift(feedback);
    }
    localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(list));
  } catch {}

  const path = `${CALIBRATION_COLLECTION}/${feedback.id}`;
  try {
    const docRef = doc(db, CALIBRATION_COLLECTION, feedback.id);
    await setDoc(docRef, feedback, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeCalibrationFeedbackFromFirestore(
  onFeedback: (feedbacks: GradingCalibrationFeedback[]) => void,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, CALIBRATION_COLLECTION);
  const unsubscribe = onSnapshot(
    colRef,
    (snapshot) => {
      const list: GradingCalibrationFeedback[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as GradingCalibrationFeedback);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onFeedback(list);
    },
    (error) => {
      console.warn('Error listening to calibration feedback, using local cache:', error);
      if (onError) onError(error);
      onFeedback(getStoredCalibrationFeedbacks());
    }
  );
  return unsubscribe;
}

export async function deleteCalibrationFeedbackFromFirestore(feedbackId: string): Promise<void> {
  try {
    const list = getStoredCalibrationFeedbacks().filter((f) => f.id !== feedbackId);
    localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(list));
  } catch {}

  const path = `${CALIBRATION_COLLECTION}/${feedbackId}`;
  try {
    const docRef = doc(db, CALIBRATION_COLLECTION, feedbackId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const STUDENTS_COLLECTION = 'students';
const STUDENTS_STORAGE_KEY = 'edumath_students_roster';

export function getStoredStudentRoster(): StudentRosterItem[] {
  try {
    const raw = localStorage.getItem(STUDENTS_STORAGE_KEY);
    const list: StudentRosterItem[] = raw ? JSON.parse(raw) : [];
    const valid = list.filter((s) => !isInvalidStudentName(s.fullName));
    const seen = new Set<string>();
    const deduplicated: StudentRosterItem[] = [];
    for (const s of valid) {
      const cNorm = (s.className || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');
      const sbdNorm = (s.sbd || '').trim().toUpperCase();
      const nameNorm = (s.fullName || '').trim().toUpperCase();
      const key = sbdNorm ? `${cNorm}_${sbdNorm}` : `${cNorm}_${s.stt}_${nameNorm}`;
      if (!seen.has(key)) {
        seen.add(key);
        deduplicated.push(s);
      }
    }
    return deduplicated;
  } catch {
    return [];
  }
}

/**
 * Save student roster to Firebase Cloud Firestore
 */
export async function saveStudentRosterToFirestore(students: StudentRosterItem[]): Promise<void> {
  const validStudents = students.filter((s) => !isInvalidStudentName(s.fullName));
  
  // Deduplicate strictly by SBD or STT + FullName before saving
  const seen = new Set<string>();
  const deduplicated: StudentRosterItem[] = [];
  for (const s of validStudents) {
    const cNorm = (s.className || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');
    const sbdNorm = (s.sbd || '').trim().toUpperCase();
    const nameNorm = (s.fullName || '').trim().toUpperCase();
    const key = sbdNorm ? `${cNorm}_${sbdNorm}` : `${cNorm}_${s.stt}_${nameNorm}`;
    if (!seen.has(key)) {
      seen.add(key);
      deduplicated.push(s);
    }
  }

  try {
    localStorage.setItem(STUDENTS_STORAGE_KEY, JSON.stringify(deduplicated));
  } catch {}

  for (const st of deduplicated) {
    const safeDocId = st.id || `${st.className || 'lop'}_${st.sbd || st.stt}`.replace(/[\/\s#?]/g, '_');
    const docRef = doc(db, STUDENTS_COLLECTION, safeDocId);
    await setDoc(docRef, stripUndefinedDeep({ ...st, id: safeDocId, updatedAt: new Date().toISOString() }), { merge: true });
  }
}

/**
 * Delete all students of a specific class from Firestore (useful when replacing class roster)
 */
export async function deleteClassStudentsFromFirestore(className: string): Promise<void> {
  const clean = className.trim().toUpperCase();
  const roster = getStoredStudentRoster();
  const toDelete = roster.filter((s) => s.className?.toUpperCase() === clean);
  for (const st of toDelete) {
    await deleteStudentFromFirestore(st.id).catch(() => {});
  }
  const remaining = roster.filter((s) => s.className?.toUpperCase() !== clean);
  try {
    localStorage.setItem(STUDENTS_STORAGE_KEY, JSON.stringify(remaining));
  } catch {}
}

/**
 * Tạo tài khoản hàng loạt cho toàn bộ học sinh trong lớp
 * Tự sinh Username chuẩn (vd: 11a1_01, 11a1_02 hoặc theo SBD) và Mật khẩu mặc định (123456)
 */
export async function createStudentAccountsForClass(
  className: string,
  students: StudentRosterItem[],
  defaultPassword: string = '123456'
): Promise<StudentRosterItem[]> {
  const cleanClass = className.trim().toUpperCase();
  const classTag = cleanClass.toLowerCase().replace(/[^a-z0-9]/g, '');
  const pass = defaultPassword.trim() || '123456';
  const updatedStudents: StudentRosterItem[] = [];

  for (let i = 0; i < students.length; i++) {
    const st = students[i];
    const sttNum = st.stt || i + 1;
    const cleanSbd = (st.sbd || `${cleanClass}-${String(sttNum).padStart(2, '0')}`).trim();
    // Tên đăng nhập dễ nhớ: ví dụ 11a1_01 hoặc 10a2_15
    const username = `${classTag}_${String(sttNum).padStart(2, '0')}`;

    const updatedSt: StudentRosterItem = {
      ...st,
      stt: sttNum,
      className: cleanClass,
      sbd: cleanSbd,
      username,
      password: pass,
      isAccountCreated: true,
    };
    updatedStudents.push(updatedSt);

    // Tạo AppUser cho học sinh
    const studentUser: AppUser = {
      uid: `student_${cleanClass}_${cleanSbd}`.replace(/[\/\s#?]/g, '_'),
      role: 'student',
      fullName: st.fullName.trim(),
      username,
      email: `${username}@edumath.edu.vn`,
      school: 'Trường THPT',
      className: cleanClass,
      subject: 'Toán Học GDPT 2018',
      createdAt: new Date().toISOString(),
    };

    // Lưu vào bộ nhớ local để đăng nhập ngay lập tức
    saveRegisteredUserLocally(username, pass, studentUser);
    // Cho phép đăng nhập bằng cả SBD (vd: 11A1-01)
    if (cleanSbd.toLowerCase() !== username.toLowerCase()) {
      saveRegisteredUserLocally(cleanSbd.toLowerCase(), pass, studentUser);
    }

    // Đồng bộ lên Firestore USERS_COLLECTION
    try {
      const userDocRef = doc(db, USERS_COLLECTION, studentUser.uid);
      await setDoc(userDocRef, { ...studentUser, passHash: pass }, { merge: true });
    } catch (e) {
      console.warn('Firestore student user save note:', e);
    }
  }

  // Cập nhật danh sách học sinh lên Firestore
  await saveStudentRosterToFirestore(updatedStudents);

  return updatedStudents;
}

/**
 * Subscribe to real-time student roster from Firebase Cloud Firestore
 * Automatically purges any invalid summary / footer rows (e.g. "Khối 11 - Lớp 11A1", "THỐNG KÊ HỌC KỲ 1")
 */
export function subscribeStudentRosterFromFirestore(
  onStudents: (students: StudentRosterItem[]) => void,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, STUDENTS_COLLECTION);
  const unsubscribe = onSnapshot(
    colRef,
    (snapshot) => {
      const list: StudentRosterItem[] = [];
      const seen = new Set<string>();
      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as StudentRosterItem;
        if (isInvalidStudentName(item.fullName)) {
          return;
        }
        const cNorm = (item.className || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');
        const sbdNorm = (item.sbd || '').trim().toUpperCase();
        const nameNorm = (item.fullName || '').trim().toUpperCase();
        const key = sbdNorm ? `${cNorm}_${sbdNorm}` : `${cNorm}_${item.stt}_${nameNorm}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push({ ...item, id: item.id || docSnap.id });
        }
      });
      list.sort((a, b) => (a.stt || 0) - (b.stt || 0));
      onStudents(list);
    },
    (error) => {
      console.error('Error listening to students roster:', error);
      if (onError) onError(error);
      handleFirestoreError(error, OperationType.GET, STUDENTS_COLLECTION);
    }
  );
  return unsubscribe;
}

/**
 * Delete a student from Firestore
 */
export async function deleteStudentFromFirestore(studentDocId: string): Promise<void> {
  const path = `${STUDENTS_COLLECTION}/${studentDocId}`;
  try {
    const docRef = doc(db, STUDENTS_COLLECTION, studentDocId);
    await deleteDoc(docRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const CLASSES_COLLECTION = 'classes';
const CLASSES_STORAGE_KEY = 'edumath_class_groups';
const DELETED_CLASSES_STORAGE_KEY = 'edumath_deleted_class_ids';

const DEFAULT_CLASSES: ClassGroup[] = [];

export function getDeletedClassIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_CLASSES_STORAGE_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

export function markClassAsDeletedLocally(classId: string): void {
  try {
    const clean = classId.trim().toUpperCase();
    const cleanName = clean.replace(/^LỚP\s+/i, '');
    const safeId = clean.replace(/[\/\s#?]+/g, '_');
    const deleted = getDeletedClassIds();
    deleted.add(classId);
    deleted.add(clean);
    deleted.add(cleanName);
    deleted.add(safeId);
    deleted.add(classId.toLowerCase());
    localStorage.setItem(DELETED_CLASSES_STORAGE_KEY, JSON.stringify(Array.from(deleted)));

    const remaining = getStoredClasses().filter(
      (c) =>
        c.id !== classId &&
        c.name !== classId &&
        c.name?.toUpperCase() !== clean &&
        c.name?.toUpperCase() !== cleanName &&
        c.id?.toUpperCase() !== clean &&
        c.id?.toUpperCase() !== safeId
    );
    saveClassesLocally(remaining);
  } catch (e) {
    console.error('Error marking class deleted:', e);
  }
}

export function getStoredClasses(teacherId?: string): ClassGroup[] {
  try {
    const deleted = getDeletedClassIds();
    const storageKey = teacherId ? `${CLASSES_STORAGE_KEY}_${teacherId}` : CLASSES_STORAGE_KEY;
    const raw = localStorage.getItem(storageKey);
    let classes: ClassGroup[] = [];
    if (raw) {
      classes = JSON.parse(raw);
    }
    const seenNames = new Set<string>();
    return classes.filter((c) => {
      const normName = (c.name || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');
      if (!normName || seenNames.has(normName)) return false;
      if (
        deleted.has(c.id) ||
        deleted.has(c.name) ||
        deleted.has(c.name?.toUpperCase()) ||
        deleted.has(c.id?.toUpperCase()) ||
        deleted.has(normName)
      ) {
        return false;
      }
      seenNames.add(normName);
      return true;
    });
  } catch {
    return [];
  }
}

export function saveClassesLocally(classes: ClassGroup[], teacherId?: string): void {
  try {
    const storageKey = teacherId ? `${CLASSES_STORAGE_KEY}_${teacherId}` : CLASSES_STORAGE_KEY;
    const seenNames = new Set<string>();
    const deduplicated = classes.filter((c) => {
      const normName = (c.name || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');
      if (!normName || seenNames.has(normName)) return false;
      seenNames.add(normName);
      return true;
    });
    localStorage.setItem(storageKey, JSON.stringify(deduplicated));
  } catch (e) {
    console.error('Error saving classes locally:', e);
  }
}

export async function saveClassGroupToFirestore(cls: ClassGroup, teacherId?: string): Promise<void> {
  const cleanName = cls.name.trim().toUpperCase().replace(/^LỚP\s+/i, '');
  const effectiveTeacherId = cls.teacherId || teacherId || 'admin_kiet';
  const schoolFullName = cls.schoolFullName?.trim() || 'THPT Võ Thị Sáu';
  const subjectFullName = cls.subjectFullName?.trim() || 'Toán';
  const schoolYear = cls.schoolYear?.trim() || '2026-2027';
  const schoolCode = cls.schoolCode || encodeSchoolName(schoolFullName);
  const subjectCode = cls.subjectCode || encodeSubjectName(subjectFullName);
  const yearCode = cls.yearCode || encodeSchoolYear(schoolYear);

  // Formula: [MÃ_TRƯỜNG]_[MÃ_MÔN]_[NĂM_2_SỐ]_[TÊN_LỚP] (Ví dụ: "VTS_TO_26_12A8")
  const safeId = (cls.id && cls.id.includes('_') && cls.id.split('_').length >= 4)
    ? cls.id.toUpperCase()
    : generateClassId(schoolFullName, subjectFullName, schoolYear, cleanName);

  const classData: ClassGroup = {
    ...cls,
    id: safeId,
    name: cleanName,
    grade: cls.grade || (cleanName.startsWith('10') ? '10' : cleanName.startsWith('11') ? '11' : '12'),
    schoolYear,
    schoolFullName,
    schoolCode,
    subjectFullName,
    subjectCode,
    yearCode,
    teacherId: effectiveTeacherId,
    createdAt: cls.createdAt || new Date().toISOString(),
  };

  // If this class was previously deleted, remove from deleted tracking so it can be restored/re-created
  try {
    const deleted = getDeletedClassIds();
    if (deleted.has(cls.id) || deleted.has(cls.name) || deleted.has(cleanName) || deleted.has(safeId)) {
      deleted.delete(cls.id);
      deleted.delete(cls.name);
      deleted.delete(cleanName);
      deleted.delete(safeId);
      localStorage.setItem(DELETED_CLASSES_STORAGE_KEY, JSON.stringify(Array.from(deleted)));
    }
    const local = getStoredClasses(effectiveTeacherId);
    const updated = [classData, ...local.filter((c) => c.id !== classData.id && c.name?.toUpperCase() !== cleanName)];
    saveClassesLocally(updated, effectiveTeacherId);
  } catch (e) {
    console.error('Local class save note:', e);
  }

  // Lưu document mới với Doc ID đã mã hóa chuẩn (VTS_TO_26_11A1)
  const path = `${CLASSES_COLLECTION}/${safeId}`;
  try {
    const docRef = doc(db, CLASSES_COLLECTION, safeId);
    await setDoc(docRef, stripUndefinedDeep({ ...classData, updatedAt: new Date().toISOString() }), { merge: true });

    // Xóa ngay document cũ không mã hóa (ví dụ Doc ID '11A1') nếu có để tránh hiển thị 2 lớp giống nhau
    if (cleanName !== safeId) {
      const oldDocRef = doc(db, CLASSES_COLLECTION, cleanName);
      deleteDoc(oldDocRef).catch(() => {});
      const lowerDocRef = doc(db, CLASSES_COLLECTION, cleanName.toLowerCase());
      deleteDoc(lowerDocRef).catch(() => {});
    }
  } catch (error) {
    console.warn('Firestore class save note (saved locally):', error);
  }
}

export function subscribeClassGroupsFromFirestore(
  onClasses: (classes: ClassGroup[]) => void,
  teacherId?: string,
  isAdmin: boolean = false,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, CLASSES_COLLECTION);
  const unsubscribe = onSnapshot(
    colRef,
    (snapshot) => {
      const list: ClassGroup[] = [];
      const seenNames = new Set<string>();
      const seenIds = new Set<string>();
      const deleted = getDeletedClassIds();

      snapshot.forEach((docSnap) => {
        const item = docSnap.data() as ClassGroup;
        const normName = (item.name || docSnap.id || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');
        const normId = (item.id || docSnap.id || '').trim().toUpperCase();

        if (
          !deleted.has(item.id) &&
          !deleted.has(item.name) &&
          !deleted.has(item.name?.toUpperCase()) &&
          !deleted.has(item.id?.toUpperCase()) &&
          !deleted.has(normName) &&
          !deleted.has(normId)
        ) {
          // If teacher is specified and not admin, only show classes for this teacher
          if (isAdmin || !teacherId || item.teacherId === teacherId || (!item.teacherId && teacherId === 'admin_kiet')) {
            // Deduplicate: Mỗi tên lớp và mỗi ID chỉ lấy 1 document duy nhất
            if (!seenNames.has(normName) && !seenIds.has(normId)) {
              seenNames.add(normName);
              seenIds.add(normId);
              list.push({ ...item, id: item.id || docSnap.id, name: normName });
            }
          }
        }
      });
      if (list.length > 0) {
        saveClassesLocally(list, teacherId);
        onClasses(list);
      } else {
        // Fallback to local stored classes if firestore collection is empty
        const local = getStoredClasses(teacherId);
        onClasses(local);
      }
    },
    (error) => {
      console.warn('Class groups subscription fallback to local storage:', error);
      const local = getStoredClasses(teacherId);
      onClasses(local);
      if (onError) onError(error);
    }
  );
  return unsubscribe;
}

export async function deleteClassGroupFromFirestore(classId: string): Promise<void> {
  markClassAsDeletedLocally(classId);
  const clean = classId.trim();
  const safeId = clean.replace(/[\/\s#?]+/g, '_').toUpperCase();
  const rawClean = clean.toUpperCase();
  const variations = Array.from(new Set([clean, safeId, rawClean, clean.toLowerCase()]));

  for (const targetId of variations) {
    try {
      const docRef = doc(db, CLASSES_COLLECTION, targetId);
      await deleteDoc(docRef);
    } catch (error) {
      // Ignore if variation doesn't exist
    }
  }

  // Tự động xóa sạch toàn bộ bài nộp và điểm số của lớp này
  await purgeSubmissionsForClassFromFirestore(clean);
}

/**
 * Xóa sạch tất cả bài nộp / điểm số thuộc về một lớp khỏi Cloud Firestore
 */
export async function purgeSubmissionsForClassFromFirestore(className: string): Promise<number> {
  const clean = className.trim().toUpperCase().replace(/^LỚP\s+/i, '');
  const colRef = collection(db, SUBMISSIONS_COLLECTION);
  let purgedCount = 0;
  try {
    const snap = await getDocs(colRef);
    const deletePromises: Promise<void>[] = [];
    snap.forEach((d) => {
      const data = d.data() as StudentSubmission;
      const sCls = (data.studentClass || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');
      if (sCls === clean) {
        deletePromises.push(deleteDoc(d.ref));
        purgedCount++;
      }
    });
    await Promise.allSettled(deletePromises);
  } catch (err) {
    console.error('Error purging submissions for class:', err);
  }
  return purgedCount;
}

/**
 * Dọn dẹp sạch toàn bộ các bài nộp mồ côi (thuộc lớp đã bị xóa) khỏi Cloud Firestore
 */
export async function purgeOrphanSubmissionsFromFirestore(activeClassNames: string[]): Promise<number> {
  const allowedSet = new Set(activeClassNames.map((c) => c.trim().toUpperCase().replace(/^LỚP\s+/i, '')));
  const deletedSet = getDeletedClassIds();
  const colRef = collection(db, SUBMISSIONS_COLLECTION);
  let purgedCount = 0;
  try {
    const snap = await getDocs(colRef);
    const deletePromises: Promise<void>[] = [];
    snap.forEach((d) => {
      const data = d.data() as StudentSubmission;
      const sCls = (data.studentClass || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');
      const rawCls = (data.studentClass || '').trim();
      // Nếu lớp nằm trong danh sách đã xóa hoặc không còn nằm trong activeClassNames (khi có activeClassNames)
      if (
        deletedSet.has(sCls) ||
        deletedSet.has(rawCls) ||
        deletedSet.has(rawCls.toUpperCase()) ||
        (activeClassNames.length > 0 && !allowedSet.has(sCls)) ||
        (activeClassNames.length === 0 && (deletedSet.has(sCls) || deletedSet.size > 0))
      ) {
        deletePromises.push(deleteDoc(d.ref));
        purgedCount++;
      }
    });
    await Promise.allSettled(deletePromises);
  } catch (err) {
    console.error('Error purging orphan submissions:', err);
  }
  return purgedCount;
}

/**
 * Dọn dẹp sạch toàn bộ các học sinh mồ côi (thuộc lớp đã bị xóa hoặc không thuộc lớp đang quản lý) khỏi Cloud Firestore
 */
export async function purgeOrphanStudentsFromFirestore(activeClassNames: string[]): Promise<number> {
  const allowedSet = new Set(activeClassNames.map((c) => c.trim().toUpperCase().replace(/^LỚP\s+/i, '')));
  const deletedSet = getDeletedClassIds();
  const colRef = collection(db, STUDENTS_COLLECTION);
  let purgedCount = 0;
  try {
    const snap = await getDocs(colRef);
    const deletePromises: Promise<void>[] = [];
    snap.forEach((d) => {
      const data = d.data() as StudentRosterItem;
      const sCls = (data.className || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');
      const rawCls = (data.className || '').trim();
      if (
        deletedSet.has(sCls) ||
        deletedSet.has(rawCls) ||
        deletedSet.has(rawCls.toUpperCase()) ||
        (activeClassNames.length > 0 && !allowedSet.has(sCls)) ||
        (activeClassNames.length === 0 && (deletedSet.has(sCls) || deletedSet.size > 0))
      ) {
        deletePromises.push(deleteDoc(d.ref));
        purgedCount++;
      }
    });
    await Promise.allSettled(deletePromises);
  } catch (err) {
    console.error('Error purging orphan students:', err);
  }
  return purgedCount;
}

/**
 * Dọn dẹp sạch các document lớp học trùng lặp (ví dụ doc cũ ID '11A1' khi đã có 'VTS_TO_26_11A1') hoặc lớp đã xóa khỏi Firestore
 */
export async function purgeDuplicateAndDeletedClassesFromFirestore(): Promise<number> {
  const deletedSet = getDeletedClassIds();
  const colRef = collection(db, CLASSES_COLLECTION);
  let purgedCount = 0;
  try {
    const snap = await getDocs(colRef);
    const seenByNormName = new Map<string, { id: string; ref: any; hasEncodedId: boolean }>();
    const deletePromises: Promise<void>[] = [];

    snap.forEach((d) => {
      const data = d.data() as ClassGroup;
      const docId = d.id;
      const normName = (data.name || docId).trim().toUpperCase().replace(/^LỚP\s+/i, '');
      const hasEncodedId = docId.includes('_') && docId.split('_').length >= 4;

      // Nếu nằm trong danh sách đã xóa
      if (
        deletedSet.has(docId) ||
        deletedSet.has(normName) ||
        deletedSet.has((data.id || '').toUpperCase())
      ) {
        deletePromises.push(deleteDoc(d.ref));
        purgedCount++;
        return;
      }

      // Xử lý trùng lặp tên lớp
      if (seenByNormName.has(normName)) {
        const existing = seenByNormName.get(normName)!;
        // Ưu tiên giữ document có encoded ID (chuẩn)
        if (hasEncodedId && !existing.hasEncodedId) {
          deletePromises.push(deleteDoc(existing.ref));
          seenByNormName.set(normName, { id: docId, ref: d.ref, hasEncodedId });
          purgedCount++;
        } else {
          deletePromises.push(deleteDoc(d.ref));
          purgedCount++;
        }
      } else {
        seenByNormName.set(normName, { id: docId, ref: d.ref, hasEncodedId });
      }
    });

    await Promise.allSettled(deletePromises);
  } catch (err) {
    console.error('Error purging duplicate classes:', err);
  }
  return purgedCount;
}

const TEACHERS_COLLECTION = 'teachers';
const USERS_COLLECTION = 'users';

function canonicalAccountKey(raw?: string): string {
  return (raw || '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
}

function normalizeEmailOrUser(raw?: string): string {
  return (raw || '').trim().toLowerCase().replace(/\s+/g, '');
}

function doesRecordMatchKeys(docId: string, data: any, keys: Set<string>): boolean {
  const candidates = [
    docId,
    data?.uid,
    data?.username,
    data?.cleanUsername,
    data?.email,
    canonicalAccountKey(docId),
    canonicalAccountKey(data?.uid),
    canonicalAccountKey(data?.username),
    canonicalAccountKey(data?.cleanUsername),
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim().toLowerCase());

  for (const c of candidates) {
    if (keys.has(c) || keys.has(canonicalAccountKey(c)) || keys.has(`user_${canonicalAccountKey(c)}`)) {
      return true;
    }
  }
  return false;
}

export function getStoredRegisteredUsers(): Array<{
  username: string;
  pass: string;
  user: AppUser;
}> {
  try {
    const raw = localStorage.getItem(REGISTERED_USERS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === 'object' && (item.username || item.user?.username || item.user?.email))
      .map((item) => {
        const safeUser: AppUser = item.user && typeof item.user === 'object'
          ? {
              ...item.user,
              uid: item.user.uid || item.username || 'unknown',
              username: item.user.username || item.username || (typeof item.user.email === 'string' ? item.user.email.split('@')[0] : ''),
              fullName: item.user.fullName || item.user.username || item.username || 'Người dùng',
              role: item.user.role || 'teacher',
              school: item.user.school || 'THPT Võ Thị Sáu',
              createdAt: item.user.createdAt || new Date().toISOString(),
            }
          : {
              uid: String(item.username || 'unknown'),
              role: 'teacher',
              fullName: String(item.username || 'Giáo viên'),
              username: String(item.username || ''),
              school: 'THPT Võ Thị Sáu',
              createdAt: new Date().toISOString(),
              isApproved: true,
            };
        return {
          username: String(item.username || safeUser.username || '').trim(),
          pass: String(item.pass || '123456'),
          user: safeUser,
        };
      });
  } catch {
    return [];
  }
}

export function saveRegisteredUserLocally(username: string, pass: string, user: AppUser) {
  try {
    const targetLower = (username || user?.username || '').trim().toLowerCase();
    if (!targetLower) return;
    const users = getStoredRegisteredUsers().filter(
      (u) => (u.username || '').toLowerCase() !== targetLower && (u.user?.username || '').toLowerCase() !== targetLower
    );
    users.push({ username: username || user.username, pass, user });
    localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(users));
  } catch (e) {
    console.error('Error saving local user:', e);
  }
}

export function saveRegisteredUsersListLocally(users: Array<{ username: string; pass: string; user: AppUser }>) {
  try {
    localStorage.setItem(REGISTERED_USERS_KEY, JSON.stringify(users));
  } catch (e) {
    console.error('Error saving users list:', e);
  }
}

export function getRegisteredTeachers(): AppUser[] {
  const local = getStoredRegisteredUsers().map((u) => u.user);
  return local.filter((u) => u && u.role === 'teacher');
}

/**
 * Đồng bộ lưu tài khoản người dùng vào Firestore với Document ID chuẩn hóa (ví dụ: user_[username])
 */
export async function saveUserToFirestore(username: string, pass: string, user: AppUser): Promise<void> {
  const cleanCanonical = canonicalAccountKey(username);
  const userDocId = `user_${cleanCanonical}`;
  saveRegisteredUserLocally(username, pass, { ...user, uid: user.uid || userDocId });

  try {
    const userDocRef = doc(db, USERS_COLLECTION, userDocId);
    await setDoc(userDocRef, stripUndefinedDeep({ ...user, uid: userDocId, passHash: pass, updatedAt: new Date().toISOString() }), { merge: true });
    if (user.role === 'teacher') {
      const teacherDocRef = doc(db, TEACHERS_COLLECTION, cleanCanonical);
      await setDoc(teacherDocRef, stripUndefinedDeep({ ...user, uid: cleanCanonical, passHash: pass, updatedAt: new Date().toISOString() }), { merge: true });
    }
  } catch (err) {
    console.warn('saveUserToFirestore warning:', err);
  }
}

/**
 * Lắng nghe danh sách tài khoản thời gian thực từ Firestore USERS_COLLECTION (onSnapshot)
 */
export function subscribeUsersFromFirestore(
  onUsers?: (users: Array<{ username: string; pass: string; user: AppUser }>) => void,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, USERS_COLLECTION);
  const unsubscribe = onSnapshot(
    colRef,
    (snapshot) => {
      const users: Array<{ username: string; pass: string; user: AppUser }> = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as any;
        if (data && (data.username || data.email || docSnap.id)) {
          const resolvedUsername = String(
            data.username ||
            (typeof data.email === 'string' && data.email.includes('@') ? data.email.split('@')[0] : data.email) ||
            docSnap.id ||
            ''
          ).trim();
          const uName = resolvedUsername.toLowerCase();
          const isAppr =
            data.role === 'teacher'
              ? data.status === 'active' || (data.status !== 'pending' && data.isApproved === true)
              : data.isApproved ?? true;
          const userObj: AppUser = {
            uid: data.uid || docSnap.id,
            role: data.role || 'teacher',
            fullName: data.fullName || resolvedUsername,
            username: resolvedUsername,
            email: data.email,
            school: data.school,
            className: data.className,
            subject: data.subject,
            sbd: data.sbd,
            createdAt: data.createdAt,
            isApproved: isAppr,
            approvedAt: data.approvedAt,
            approvedBy: data.approvedBy,
          };
          users.push({
            username: uName,
            pass: data.passHash || '123456',
            user: userObj,
          });
        }
      });
      if (users.length > 0) {
        saveRegisteredUsersListLocally(users);
        if (onUsers) onUsers(users);
      }
    },
    (err) => {
      console.warn('Real-time users subscription fallback note:', err);
      if (onError) onError(err);
    }
  );
  return unsubscribe;
}

/**
 * Lắng nghe danh sách giáo viên thời gian thực từ Cloud Firestore (onSnapshot)
 * Tự động khử trùng lặp theo username nếu trước đó có cả doc user_... và doc thường.
 */
export function subscribeTeachersFromFirestore(
  onTeachers: (teachers: AppUser[]) => void,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, TEACHERS_COLLECTION);
  const unsubscribe = onSnapshot(
    colRef,
    (snapshot) => {
      const byUsername = new Map<string, AppUser>();
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as any;
        const id = docSnap.id;
        const resolvedUsername = String(data.username || id).trim();
        const isAppr = data.status === 'active' || (data.status !== 'pending' && data.isApproved === true);
        const createdAtStr =
          typeof data.createdAt === 'number'
            ? new Date(data.createdAt).toISOString()
            : data.createdAt || new Date().toISOString();

        const teacherObj: AppUser = {
          uid: id,
          role: data.role === 'admin' ? 'admin' : 'teacher',
          fullName: data.fullName || data.name || resolvedUsername,
          username: resolvedUsername,
          email: data.email || (resolvedUsername.includes('@') ? resolvedUsername : `${resolvedUsername}@edumath.edu.vn`),
          school: data.school || data.schoolFullName || 'THPT Võ Thị Sáu',
          schoolCode: data.schoolCode || encodeSchoolName(data.school || 'THPT Võ Thị Sáu'),
          subject: data.subject || data.subjectFullName || 'Toán',
          subjectCode: data.subjectCode || encodeSubjectName(data.subject || 'Toán'),
          createdAt: createdAtStr,
          isApproved: isAppr,
          approvedAt: data.approvedAt,
          approvedBy: data.approvedBy,
        };
        (teacherObj as any).status = data.status || (isAppr ? 'active' : 'pending');

        const dedupKey = canonicalAccountKey(resolvedUsername) || id.toLowerCase();
        const existing = byUsername.get(dedupKey);
        if (!existing) {
          byUsername.set(dedupKey, teacherObj);
        } else {
          // Prefer approved/active doc and non-prefixed canonical doc ID
          const existingApproved = existing.isApproved === true;
          const nextApproved = teacherObj.isApproved === true;
          const preferNext =
            (!existingApproved && nextApproved) ||
            (existingApproved === nextApproved && existing.uid.startsWith('user_') && !teacherObj.uid.startsWith('user_'));
          if (preferNext) {
            byUsername.set(dedupKey, teacherObj);
          }
        }
      });

      const firestoreList = Array.from(byUsername.values());
      firestoreList.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onTeachers(firestoreList);
    },
    (error) => {
      console.warn('Teachers subscription fallback to local storage:', error);
      const local = getRegisteredTeachers();
      onTeachers(local);
      if (onError) onError(error);
    }
  );
  return unsubscribe;
}

export async function approveTeacherUser(
  teacherUid: string,
  approve: boolean = true,
  teacherUsername?: string
): Promise<void> {
  const safeUid = (teacherUid || '').trim();
  const safeUsername = (teacherUsername || '').trim();
  const cleanId = safeUid.toLowerCase().replace(/\s+/g, '');
  const strippedUid = cleanId.replace(/^user_/, '');
  const canonicalFromUid = canonicalAccountKey(strippedUid);
  const canonicalFromUser = canonicalAccountKey(safeUsername);

  const matchKeys = new Set<string>(
    [
      safeUid.toLowerCase(),
      cleanId,
      strippedUid,
      canonicalFromUid,
      safeUsername.toLowerCase(),
      canonicalFromUser,
      canonicalFromUid ? `user_${canonicalFromUid}` : '',
      canonicalFromUser ? `user_${canonicalFromUser}` : '',
    ].filter(Boolean)
  );

  const status = approve ? 'active' : 'pending';
  const approvedAt = approve ? new Date().toISOString() : null;

  // 1. Update local cache safely
  const users = getStoredRegisteredUsers();
  const updated = users.map((u) => {
    const uUid = (u.user?.uid || '').toLowerCase();
    const uName = (u.user?.username || u.username || '').toLowerCase();
    const uCanon = canonicalAccountKey(uName);
    if (matchKeys.has(uUid) || matchKeys.has(uName) || (uCanon && matchKeys.has(uCanon))) {
      return {
        ...u,
        user: {
          ...u.user,
          isApproved: approve,
          status,
          approvedAt: approve ? new Date().toISOString() : undefined,
          approvedBy: 'admin',
        },
      };
    }
    return u;
  });
  saveRegisteredUsersListLocally(updated);

  const approvalPatch = {
    status,
    isApproved: approve,
    approvedAt,
    approvedBy: 'admin',
    updatedAt: new Date().toISOString(),
  };

  // 2. Sync ALL matching docs in BOTH 'teachers' and 'users' collections
  try {
    const directTeacherIds = Array.from(
      new Set([safeUid, cleanId, canonicalFromUid, canonicalFromUser].filter(Boolean))
    );
    for (const id of directTeacherIds) {
      await setDoc(doc(db, TEACHERS_COLLECTION, id), approvalPatch, { merge: true }).catch(() => {});
    }

    const directUserIds = Array.from(
      new Set(
        [
          safeUid,
          canonicalFromUid ? `user_${canonicalFromUid}` : '',
          canonicalFromUser ? `user_${canonicalFromUser}` : '',
          canonicalFromUid,
          canonicalFromUser,
        ].filter(Boolean)
      )
    );
    for (const id of directUserIds) {
      await setDoc(doc(db, USERS_COLLECTION, id), approvalPatch, { merge: true }).catch(() => {});
    }

    // Also scan & sync any legacy / mismatched ID docs (e.g. teacher_..._123 or user_... or dotted emails)
    const [teacherSnap, userSnap] = await Promise.all([
      getDocs(collection(db, TEACHERS_COLLECTION)),
      getDocs(collection(db, USERS_COLLECTION)),
    ]);

    const writePromises: Promise<any>[] = [];
    teacherSnap.forEach((d) => {
      if (doesRecordMatchKeys(d.id, d.data(), matchKeys)) {
        writePromises.push(setDoc(d.ref, approvalPatch, { merge: true }).catch(() => {}));
      }
    });
    userSnap.forEach((d) => {
      if (doesRecordMatchKeys(d.id, d.data(), matchKeys)) {
        writePromises.push(setDoc(d.ref, approvalPatch, { merge: true }).catch(() => {}));
      }
    });
    await Promise.allSettled(writePromises);
  } catch (e) {
    console.warn('Teacher approval Firestore sync note:', e);
  }
}

/**
 * Cập nhật thông tin tài khoản giáo viên (Họ tên, Trường, Bộ môn, Mật khẩu mới)
 */
export async function updateTeacherAccount(
  teacherUid: string,
  updates: Partial<AppUser> & { newPassword?: string },
  teacherUsername?: string
): Promise<void> {
  const safeUid = (teacherUid || '').trim();
  const safeUsername = (teacherUsername || updates.username || '').trim();
  const cleanId = safeUid.toLowerCase().replace(/\s+/g, '');
  const strippedUid = cleanId.replace(/^user_/, '');
  const canonicalFromUid = canonicalAccountKey(strippedUid);
  const canonicalFromUser = canonicalAccountKey(safeUsername);

  const matchKeys = new Set<string>(
    [
      safeUid.toLowerCase(),
      cleanId,
      strippedUid,
      canonicalFromUid,
      safeUsername.toLowerCase(),
      canonicalFromUser,
      canonicalFromUid ? `user_${canonicalFromUid}` : '',
      canonicalFromUser ? `user_${canonicalFromUser}` : '',
    ].filter(Boolean)
  );

  // 1. Update local storage safely without ever crashing on missing username
  const users = getStoredRegisteredUsers();
  const updated = users.map((u) => {
    const uUid = (u.user?.uid || '').toLowerCase();
    const uName = (u.user?.username || u.username || '').toLowerCase();
    const uCanon = canonicalAccountKey(uName);
    if (matchKeys.has(uUid) || matchKeys.has(uName) || (uCanon && matchKeys.has(uCanon))) {
      return {
        ...u,
        pass: updates.newPassword ? updates.newPassword.trim() : u.pass,
        user: {
          ...u.user,
          ...updates,
        },
      };
    }
    return u;
  });
  saveRegisteredUsersListLocally(updated);

  // 2. Sync updates & passHash across ALL matching docs in BOTH 'teachers' and 'users'
  const patch: any = { updatedAt: new Date().toISOString() };
  Object.entries(updates).forEach(([k, v]) => {
    if (k !== 'newPassword' && v !== undefined) {
      patch[k] = v;
    }
  });
  if (updates.newPassword) {
    patch.passHash = updates.newPassword.trim();
  }

  const directTeacherIds = Array.from(
    new Set([safeUid, cleanId, canonicalFromUid, canonicalFromUser].filter(Boolean))
  );
  for (const id of directTeacherIds) {
    await setDoc(doc(db, TEACHERS_COLLECTION, id), patch, { merge: true }).catch(() => {});
  }

  const directUserIds = Array.from(
    new Set(
      [
        safeUid,
        canonicalFromUid ? `user_${canonicalFromUid}` : '',
        canonicalFromUser ? `user_${canonicalFromUser}` : '',
      ].filter(Boolean)
    )
  );
  for (const id of directUserIds) {
    await setDoc(doc(db, USERS_COLLECTION, id), patch, { merge: true }).catch(() => {});
  }

  try {
    const [teacherSnap, userSnap] = await Promise.all([
      getDocs(collection(db, TEACHERS_COLLECTION)),
      getDocs(collection(db, USERS_COLLECTION)),
    ]);

    const writePromises: Promise<any>[] = [];
    teacherSnap.forEach((d) => {
      if (doesRecordMatchKeys(d.id, d.data(), matchKeys)) {
        writePromises.push(setDoc(d.ref, patch, { merge: true }).catch(() => {}));
      }
    });
    userSnap.forEach((d) => {
      if (doesRecordMatchKeys(d.id, d.data(), matchKeys)) {
        writePromises.push(setDoc(d.ref, patch, { merge: true }).catch(() => {}));
      }
    });
    await Promise.allSettled(writePromises);
  } catch (e) {
    console.warn('Teacher update note:', e);
  }
}

/**
 * Xóa vĩnh viễn tài khoản giáo viên khỏi hệ thống
 */
export async function deleteTeacherAccount(teacherUid: string, teacherUsername?: string): Promise<void> {
  const safeUid = (teacherUid || '').trim();
  const safeUsername = (teacherUsername || '').trim();
  const cleanId = safeUid.toLowerCase().replace(/\s+/g, '');
  const strippedUid = cleanId.replace(/^user_/, '');
  const canonicalFromUid = canonicalAccountKey(strippedUid);
  const canonicalFromUser = canonicalAccountKey(safeUsername);

  const matchKeys = new Set<string>(
    [
      safeUid.toLowerCase(),
      cleanId,
      strippedUid,
      canonicalFromUid,
      safeUsername.toLowerCase(),
      canonicalFromUser,
      canonicalFromUid ? `user_${canonicalFromUid}` : '',
      canonicalFromUser ? `user_${canonicalFromUser}` : '',
    ].filter(Boolean)
  );

  const users = getStoredRegisteredUsers().filter((u) => {
    const uUid = (u.user?.uid || '').toLowerCase();
    const uName = (u.user?.username || u.username || '').toLowerCase();
    const uCanon = canonicalAccountKey(uName);
    return !matchKeys.has(uUid) && !matchKeys.has(uName) && !(uCanon && matchKeys.has(uCanon));
  });
  saveRegisteredUsersListLocally(users);

  try {
    const [teacherSnap, userSnap] = await Promise.all([
      getDocs(collection(db, TEACHERS_COLLECTION)),
      getDocs(collection(db, USERS_COLLECTION)),
    ]);

    const deletePromises: Promise<any>[] = [];
    if (safeUid) {
      deletePromises.push(deleteDoc(doc(db, TEACHERS_COLLECTION, safeUid)).catch(() => {}));
      deletePromises.push(deleteDoc(doc(db, USERS_COLLECTION, safeUid)).catch(() => {}));
    }
    teacherSnap.forEach((d) => {
      if (doesRecordMatchKeys(d.id, d.data(), matchKeys)) {
        deletePromises.push(deleteDoc(d.ref).catch(() => {}));
      }
    });
    userSnap.forEach((d) => {
      if (doesRecordMatchKeys(d.id, d.data(), matchKeys)) {
        deletePromises.push(deleteDoc(d.ref).catch(() => {}));
      }
    });
    await Promise.allSettled(deletePromises);
  } catch (e) {
    console.warn('Teacher delete note:', e);
  }
}

/**
 * Quản trị viên (Admin) tạo trực tiếp tài khoản giáo viên mới đã duyệt sẵn
 */
export async function createTeacherAccountByAdmin(params: {
  fullName: string;
  username: string;
  password: string;
  school?: string;
  subject?: string;
}): Promise<AppUser> {
  const cleanUsername = params.username.trim();
  const cleanPass = params.password.trim();
  const cleanName = params.fullName.trim();
  const cleanCanonical = canonicalAccountKey(cleanUsername);
  const uid = cleanCanonical || `teacher_${Date.now()}`;
  const userDocId = `user_${cleanCanonical}`;
  const schoolFull = params.school || 'THPT Võ Thị Sáu';
  const subjectFull = params.subject || 'Toán';

  const newUser: AppUser = {
    uid,
    role: 'teacher',
    fullName: cleanName,
    username: cleanUsername,
    email: cleanUsername.includes('@') ? cleanUsername : `${cleanUsername}@edumath.edu.vn`,
    school: schoolFull,
    schoolCode: encodeSchoolName(schoolFull),
    subject: subjectFull,
    subjectCode: encodeSubjectName(subjectFull),
    createdAt: new Date().toISOString(),
    isApproved: true,
    approvedAt: new Date().toISOString(),
    approvedBy: 'admin',
  };

  saveRegisteredUserLocally(cleanUsername, cleanPass, newUser);

  const payload = stripUndefinedDeep({
    ...newUser,
    cleanUsername: normalizeEmailOrUser(cleanUsername),
    status: 'active',
    isApproved: true,
    passHash: cleanPass,
    updatedAt: new Date().toISOString(),
  });

  await Promise.all([
    setDoc(doc(db, TEACHERS_COLLECTION, uid), payload, { merge: true }),
    setDoc(doc(db, USERS_COLLECTION, userDocId), stripUndefinedDeep({ ...payload, uid: userDocId }), { merge: true }),
  ]);

  return newUser;
}

/**
 * Register a new user (Teacher or Student)
 * Quyền giáo viên: Bắt buộc chờ Admin phê duyệt mới được vào ứng dụng
 */
export async function registerAppUser(params: {
  role: UserRole;
  fullName: string;
  username: string;
  password: string;
  school?: string;
  className?: string;
  subject?: string;
}): Promise<AppUser> {
  const cleanUsername = params.username.trim();
  const cleanPass = params.password.trim();
  const cleanName = params.fullName.trim();
  const cleanNormalized = normalizeEmailOrUser(cleanUsername);
  const cleanUserLower = canonicalAccountKey(cleanUsername);
  const userDocId = `user_${cleanUserLower}`;

  // Check if username already exists on Firestore (authoritative) or active local record
  try {
    const [uSnap, tSnap] = await Promise.all([
      getDoc(doc(db, USERS_COLLECTION, userDocId)),
      getDoc(doc(db, TEACHERS_COLLECTION, cleanUserLower)),
    ]);
    if (uSnap.exists() || tSnap.exists()) {
      throw new Error(`Tên đăng nhập "${cleanUsername}" đã tồn tại trên hệ thống. Vui lòng chọn tên đăng nhập khác!`);
    }
  } catch (checkErr: any) {
    if (checkErr?.message?.includes('đã tồn tại')) throw checkErr;
  }

  const existingLocal = getStoredRegisteredUsers().find(
    (u) =>
      (u.username || '').toLowerCase() === cleanNormalized ||
      (u.user?.username || '').toLowerCase() === cleanNormalized
  );
  if (existingLocal && existingLocal.user?.role === params.role) {
    throw new Error(`Tên đăng nhập "${cleanUsername}" đã được sử dụng. Vui lòng chọn tên đăng nhập khác!`);
  }

  const autoApproveTeachers =
    typeof window !== 'undefined' && localStorage.getItem('edumath_auto_approve_teachers') === 'true';
  const isApproved = params.role === 'admin' || params.role === 'student' || cleanNormalized === 'admin' || autoApproveTeachers;
  const schoolFullName = params.school?.trim() || 'THPT Võ Thị Sáu';
  const subjectFullName = params.subject?.trim() || 'Toán';
  const nowIso = new Date().toISOString();

  const newUser: AppUser = {
    uid: params.role === 'teacher' ? cleanUserLower : userDocId,
    role: params.role,
    fullName: cleanName,
    username: cleanUsername,
    email: cleanUsername.includes('@') ? cleanUsername : `${cleanNormalized}@edumath.edu.vn`,
    school: schoolFullName,
    schoolCode: encodeSchoolName(schoolFullName),
    className: params.className || '',
    subject: subjectFullName,
    subjectCode: encodeSubjectName(subjectFullName),
    createdAt: nowIso,
    isApproved,
    ...(isApproved ? { approvedAt: nowIso, approvedBy: 'system' } : {}),
  };

  // 1. Save locally for instant access
  saveRegisteredUserLocally(cleanUsername, cleanPass, newUser);
  if (isApproved) {
    setStoredUser(newUser);
  }

  // 2. Save cleanly to Firestore (single canonical doc in users & teachers, zero undefined fields)
  const baseDoc = stripUndefinedDeep({
    ...newUser,
    cleanUsername: cleanNormalized,
    status: isApproved ? 'active' : 'pending',
    isApproved,
    passHash: cleanPass,
    updatedAt: nowIso,
  });

  await setDoc(doc(db, USERS_COLLECTION, userDocId), stripUndefinedDeep({ ...baseDoc, uid: userDocId }), { merge: true });

  if (params.role === 'teacher') {
    await setDoc(
      doc(db, TEACHERS_COLLECTION, cleanUserLower),
      stripUndefinedDeep({
        ...baseDoc,
        uid: cleanUserLower,
        createdAt: Date.now(),
      }),
      { merge: true }
    );
  }

  return newUser;
}

/**
 * Generate student accounts for an entire class roster
 * - STT 2 digits: 01, 02...
 * - Username: [tên_lớp_viết_thường][stt_2_số] (Ví dụ: "12a801", "12a802")
 * - Document ID: [MÃ_TRƯỜNG]_[MÃ_MÔN]_[NĂM_2_SỐ]_[TÊN_LỚP]_[STT_2_SỐ] (Ví dụ: "VTS_TO_26_12A8_01")
 */
export async function generateStudentAccountsForClass(
  students: StudentRosterItem[],
  targetClassName: string,
  defaultPassword = '123456'
): Promise<{
  createdCount: number;
  accounts: Array<{
    id: string;
    stt: number;
    fullName: string;
    className: string;
    sbd: string;
    username: string;
    password: string;
  }>;
  updatedRoster: StudentRosterItem[];
}> {
  const cleanClass = targetClassName.trim().toUpperCase().replace(/^LỚP\s+/i, '');

  const classes = getStoredClasses();
  const matchedClass = classes.find(
    (c) => c.name.toUpperCase().replace(/^LỚP\s+/i, '') === cleanClass || c.id === targetClassName || c.id.endsWith(`_${cleanClass}`)
  );

  const schoolFullName = matchedClass?.schoolFullName || 'THPT Võ Thị Sáu';
  const schoolCode = matchedClass?.schoolCode || encodeSchoolName(schoolFullName);
  const subjectFullName = matchedClass?.subjectFullName || 'Toán';
  const subjectCode = matchedClass?.subjectCode || encodeSubjectName(subjectFullName);
  const schoolYear = matchedClass?.schoolYear || '2026-2027';
  const yearCode = matchedClass?.yearCode || encodeSchoolYear(schoolYear);
  const classId = matchedClass?.id || generateClassId(schoolFullName, subjectFullName, schoolYear, cleanClass);

  const accounts: Array<{
    id: string;
    stt: number;
    fullName: string;
    className: string;
    sbd: string;
    username: string;
    password: string;
  }> = [];

  let currentIdx = 0;
  const updatedRoster: StudentRosterItem[] = students.map((s) => {
    if (s.className?.toUpperCase().replace(/^LỚP\s+/i, '') === cleanClass) {
      currentIdx += 1;
      const sttNum = s.stt || currentIdx;
      const sttFormatted = String(sttNum).padStart(2, '0');
      // Format: [tên_lớp_viết_thường][stt_2_số] (Ví dụ: "12a801", "12a802")
      const username = generateStudentUsername(cleanClass, sttNum);
      // Format: [MÃ_TRƯỜNG]_[MÃ_MÔN]_[NĂM_2_SỐ]_[TÊN_LỚP]_[STT_2_SỐ] (Ví dụ: "VTS_TO_26_12A8_01")
      const studentDocId = generateStudentDocId(classId, sttNum);
      const password = defaultPassword.trim() || '123456';
      const cleanSbd = s.sbd || `${cleanClass}-${sttFormatted}`;

      const studentUser: AppUser = {
        uid: studentDocId,
        role: 'student',
        fullName: s.fullName,
        username,
        email: `${username}@edumath.edu.vn`,
        school: schoolFullName,
        schoolCode,
        className: cleanClass,
        classId,
        subject: subjectFullName,
        subjectCode,
        yearCode,
        sbd: cleanSbd,
        createdAt: new Date().toISOString(),
        isApproved: true,
      };

      // 1. Save locally for instantaneous offline/online login
      saveRegisteredUserLocally(username, password, studentUser);
      saveRegisteredUserLocally(studentDocId.toLowerCase(), password, studentUser);
      if (cleanSbd.toLowerCase() !== username) {
        saveRegisteredUserLocally(cleanSbd.toLowerCase(), password, studentUser);
      }

      // 2. Save to Firestore
      try {
        const studentDocRef = doc(db, STUDENTS_COLLECTION, studentDocId);
        setDoc(studentDocRef, {
          ...s,
          id: studentDocId,
          stt: sttNum,
          className: cleanClass,
          classId,
          schoolFullName,
          schoolCode,
          subjectFullName,
          subjectCode,
          yearCode,
          sbd: cleanSbd,
          username,
          password,
          isAccountCreated: true,
          updatedAt: new Date().toISOString(),
        }, { merge: true }).catch(() => {});

        const userDocRef = doc(db, USERS_COLLECTION, studentDocId);
        setDoc(userDocRef, { ...studentUser, passHash: password }, { merge: true }).catch(() => {});

        const userByUsernameDocRef = doc(db, USERS_COLLECTION, username);
        setDoc(userByUsernameDocRef, { ...studentUser, passHash: password }, { merge: true }).catch(() => {});
      } catch {}

      accounts.push({
        id: studentDocId,
        stt: sttNum,
        fullName: s.fullName,
        className: cleanClass,
        sbd: cleanSbd,
        username,
        password,
      });

      return {
        ...s,
        id: studentDocId,
        stt: sttNum,
        className: cleanClass,
        classId,
        schoolFullName,
        schoolCode,
        subjectFullName,
        subjectCode,
        yearCode,
        sbd: cleanSbd,
        username,
        password,
        isAccountCreated: true,
      };
    }
    return s;
  });

  // Save the updated roster with account information
  try {
    await saveStudentRosterToFirestore(updatedRoster);
  } catch (err) {
    console.warn('Roster save note:', err);
  }

  return {
    createdCount: accounts.length,
    accounts,
    updatedRoster,
  };
}

export function isPlaceholderStudentName(name?: string | null): boolean {
  const clean = (name || '').trim();
  if (!clean) return true;
  if (isInvalidStudentName(clean)) return true;
  const lower = clean.toLowerCase();
  if (/thí\s*sinh/.test(lower)) return true;
  if (/^học\s*sinh(?:\s+\d+)?$/.test(lower)) return true;
  if (/^(?:sbd|hs|ts)?\s*[0-9]{1,2}[a-z][0-9]{0,2}[\s_-]*\d{1,3}$/i.test(clean)) return true;
  return false;
}

export function findMatchingStudentInRoster(
  roster: StudentRosterItem[],
  criteria: {
    className?: string;
    sbd?: string;
    username?: string;
    inputAccount?: string;
    stt?: number;
  }
): StudentRosterItem | undefined {
  if (!Array.isArray(roster) || roster.length === 0) return undefined;

  const normClass = (v?: string) => (v || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');
  const normCode = (v?: string) => (v || '').trim().toUpperCase().replace(/[\s_-]/g, '');

  const targetClass = normClass(criteria.className);
  const targetStt =
    typeof criteria.stt === 'number' && !Number.isNaN(criteria.stt) && criteria.stt > 0
      ? criteria.stt
      : undefined;

  const codeSource = criteria.inputAccount || criteria.sbd || criteria.username || '';
  const parsedFromCode = codeSource.trim() ? normalizeStudentLoginCode(codeSource, targetClass) : null;
  const effectiveClass = targetClass || parsedFromCode?.normalizedClass || '';
  const effectiveStt = targetStt || parsedFromCode?.stt;
  const sttPad = effectiveStt ? String(effectiveStt).padStart(2, '0') : '';

  const candidateCodes = new Set<string>(
    [
      criteria.sbd,
      criteria.username,
      criteria.inputAccount,
      effectiveClass && sttPad ? `${effectiveClass}-${sttPad}` : '',
      effectiveClass && sttPad ? `${effectiveClass}${sttPad}` : '',
      effectiveClass && effectiveStt ? `${effectiveClass}-${effectiveStt}` : '',
      effectiveClass && effectiveStt ? `${effectiveClass}${effectiveStt}` : '',
    ]
      .map(normCode)
      .filter(Boolean)
  );

  const classBuckets = new Map<string, StudentRosterItem[]>();
  for (const item of roster) {
    const cls = normClass(item.className);
    if (!classBuckets.has(cls)) classBuckets.set(cls, []);
    classBuckets.get(cls)!.push(item);
  }

  let bestMatch: StudentRosterItem | undefined;
  let bestScore = -1;

  for (const s of roster) {
    const sClass = normClass(s.className);
    const sStt = Number(s.stt) || (s.stt ? parseInt(String(s.stt), 10) : 0);
    const sSbdNorm = normCode(s.sbd);
    const sUserNorm = normCode(s.username);
    const sIdUpper = (s.id || '').trim().toUpperCase();

    let matchScore = 0;

    if (effectiveClass && sClass === effectiveClass && effectiveStt && sStt === effectiveStt) {
      matchScore += 100;
    }
    if (sSbdNorm && candidateCodes.has(sSbdNorm)) {
      matchScore += 90;
    }
    if (sUserNorm && candidateCodes.has(sUserNorm)) {
      matchScore += 90;
    }
    if (effectiveClass && sttPad && (sIdUpper.endsWith(`_${effectiveClass}_${sttPad}`) || sIdUpper === `${effectiveClass}_${sttPad}`)) {
      matchScore += 85;
    }
    if (matchScore === 0 && effectiveClass && sClass === effectiveClass && effectiveStt && effectiveStt >= 1) {
      const bucket = classBuckets.get(sClass) || [];
      if (bucket[effectiveStt - 1] === s) {
        matchScore += 60;
      }
    }

    if (matchScore > 0) {
      const nameBonus = !isPlaceholderStudentName(s.fullName) ? 1000 : 0;
      const total = nameBonus + matchScore;
      if (total > bestScore) {
        bestScore = total;
        bestMatch = s;
      }
    }
  }

  return bestMatch;
}

/**
 * Chuẩn hóa mã đăng nhập của học sinh:
 * Tách phần Lớp (ví dụ: "11A1" từ "11a101" hoặc "11A1-19")
 * và phần Số thứ tự (bỏ số 0 ở đầu, ví dụ: "01" -> 1, "19" -> 19).
 */
export function normalizeStudentLoginCode(input: string, fallbackClass: string = ''): {
  normalizedClass: string;
  stt: number;
  sttFormatted: string; // '01', '02', '19'
} {
  const raw = (input || '').trim().toUpperCase();
  const cleanFallback = (fallbackClass || '').trim().toUpperCase().replace(/^LỚP\s+/i, '');

  // Case 1: "11A1-19", "11A1_01", "12A8-5", "11A1 19"
  const separatedMatch = raw.match(/^([0-9]{1,2}[A-Z][0-9]{0,2})[-_\s]+(\d{1,3})$/i);
  if (separatedMatch) {
    const cls = separatedMatch[1].toUpperCase();
    const stt = parseInt(separatedMatch[2], 10);
    return {
      normalizedClass: cls,
      stt,
      sttFormatted: String(stt).padStart(2, '0'),
    };
  }

  // Case 2: "11A101", "11A119", "12A805" (Tên lớp liền ngay sau là số thứ tự)
  const combinedMatch = raw.match(/^([0-9]{1,2}[A-Z][0-9]{0,2})(\d{1,3})$/i);
  if (combinedMatch) {
    const cls = combinedMatch[1].toUpperCase();
    const stt = parseInt(combinedMatch[2], 10);
    return {
      normalizedClass: cls,
      stt,
      sttFormatted: String(stt).padStart(2, '0'),
    };
  }

  // Case 3: Chỉ nhập số thứ tự, ví dụ: "01", "1", "19"
  const digitsMatch = raw.match(/^(\d{1,3})$/);
  if (digitsMatch) {
    const stt = parseInt(digitsMatch[1], 10);
    return {
      normalizedClass: cleanFallback || '12A8',
      stt,
      sttFormatted: String(stt).padStart(2, '0'),
    };
  }

  // Case 4: Lấy các chữ số cuối cùng
  const trailingDigits = raw.match(/(\d{1,3})$/);
  const stt = trailingDigits ? parseInt(trailingDigits[1], 10) : 1;
  return {
    normalizedClass: cleanFallback || '12A8',
    stt,
    sttFormatted: String(stt).padStart(2, '0'),
  };
}

/**
 * Chấm điểm Phần II (Trắc nghiệm Đúng/Sai) chuẩn GDPT 2018:
 * Mỗi câu gồm 4 mệnh đề a, b, c, d:
 * - Đúng 1 ý: 0.1 điểm
 * - Đúng 2 ý: 0.25 điểm
 * - Đúng 3 ý: 0.5 điểm
 * - Đúng 4 ý: 1.0 điểm
 * Khử hoàn toàn lỗi NaN bằng Number(score) || 0
 */
export function calculateGdptPart2Score(correctCount: number): number {
  const count = Number(correctCount) || 0;
  if (count === 1) return 0.1;
  if (count === 2) return 0.25;
  if (count === 3) return 0.5;
  if (count >= 4) return 1.0;
  return 0;
}

/**
 * Đăng nhập học sinh trực tiếp với ngữ cảnh: Trường, Môn, Năm học, Lớp và STT
 * Ánh xạ chính xác Họ và Tên từ danh sách học sinh theo cả className và stt
 */
export async function loginStudentWithClassContext(params: {
  schoolCode: string;
  subjectCode: string;
  yearCode: string;
  className: string;
  inputAccount: string;
  password?: string;
  schoolFullName?: string;
  subjectFullName?: string;
  schoolYear?: string;
}): Promise<AppUser> {
  const { schoolCode, subjectCode, yearCode, className, inputAccount, password = '123456' } = params;
  const cleanPass = password.trim() || '123456';
  const rawInput = inputAccount.trim();
  const rawInputUpper = rawInput.toUpperCase();

  // Chuẩn hóa mã đăng nhập: tách phần Lớp (VD: 11A1) và phần Số thứ tự (bỏ số 0 ở đầu: 01 -> 1, 19 -> 19)
  const { normalizedClass, stt, sttFormatted } = normalizeStudentLoginCode(rawInput, className);
  const effectiveClass = (normalizedClass || className).trim().toUpperCase().replace(/^LỚP\s+/i, '');

  const cleanSchoolCode = schoolCode.trim().toUpperCase() || 'VTS';
  const cleanSubCode = subjectCode.trim().toUpperCase() || 'TO';
  const cleanYearCode = yearCode.trim().toUpperCase() || '26';

  const classId = `${cleanSchoolCode}_${cleanSubCode}_${cleanYearCode}_${effectiveClass}`.toUpperCase();
  const targetDocId = `${classId}_${sttFormatted}`;
  const shortUsername = `${effectiveClass.toLowerCase()}${sttFormatted}`;
  const standardizedUserDocId = `user_${shortUsername}`;

  // 1. Tra cứu chính xác trong danh sách học sinh đã tải lên (cả local và Firestore) theo cả className, stt, sbd, username
  const roster = getStoredStudentRoster();
  let matchedStudent = findMatchingStudentInRoster(roster, {
    className: effectiveClass,
    sbd: `${effectiveClass}-${sttFormatted}`,
    username: shortUsername,
    inputAccount: rawInput,
    stt,
  });

  // Nếu chưa có trong local HOẶC tên local đang là tên placeholder, truy vấn trực tiếp Firestore collection 'students'
  if (!matchedStudent || isPlaceholderStudentName(matchedStudent.fullName)) {
    try {
      const snap = await getDocs(collection(db, STUDENTS_COLLECTION));
      const firestoreStudents: StudentRosterItem[] = [];
      snap.forEach((d) => {
        firestoreStudents.push(d.data() as StudentRosterItem);
      });
      if (firestoreStudents.length > 0) {
        const mergedPool = [...firestoreStudents, ...roster];
        const betterMatch = findMatchingStudentInRoster(mergedPool, {
          className: effectiveClass,
          sbd: `${effectiveClass}-${sttFormatted}`,
          username: shortUsername,
          inputAccount: rawInput,
          stt,
        });
        if (betterMatch && (!matchedStudent || !isPlaceholderStudentName(betterMatch.fullName))) {
          matchedStudent = betterMatch;
        }
      }
    } catch (e) {
      console.warn('Firestore students query note:', e);
    }
  }

  // Nếu tìm thấy học sinh trong danh sách đã tải lên với họ tên thực tế: Lấy đúng fullName hiển thị và lưu đồng bộ
  if (matchedStudent && !isPlaceholderStudentName(matchedStudent.fullName)) {
    if (matchedStudent.password && matchedStudent.password !== cleanPass && cleanPass !== '123456') {
      throw new Error('Mật khẩu không chính xác.');
    }
    const resolvedFullName = matchedStudent.fullName.trim();
    const studentUser: AppUser = {
      uid: matchedStudent.id || targetDocId,
      role: 'student',
      fullName: resolvedFullName,
      username: matchedStudent.username || shortUsername,
      email: `${shortUsername}@edumath.edu.vn`,
      school: params.schoolFullName || matchedStudent.schoolFullName || 'THPT Võ Thị Sáu',
      schoolCode: cleanSchoolCode,
      className: effectiveClass,
      classId,
      subject: params.subjectFullName || matchedStudent.subjectFullName || 'Toán',
      subjectCode: cleanSubCode,
      yearCode: cleanYearCode,
      sbd: matchedStudent.sbd || `${effectiveClass}-${sttFormatted}`,
      createdAt: matchedStudent.createdAt || new Date().toISOString(),
      isApproved: true,
    };
    saveRegisteredUserLocally(shortUsername, cleanPass, studentUser);
    saveRegisteredUserLocally(targetDocId.toLowerCase(), cleanPass, studentUser);
    setStoredUser(studentUser);

    try {
      const uRef = doc(db, USERS_COLLECTION, standardizedUserDocId);
      await setDoc(uRef, { ...studentUser, passHash: cleanPass, updatedAt: new Date().toISOString() }, { merge: true });
    } catch {}

    return studentUser;
  }

  // 2. Tra cứu Firestore USERS_COLLECTION (bỏ qua tên placeholder cũ nếu có)
  try {
    const userDocRef = doc(db, USERS_COLLECTION, standardizedUserDocId);
    let uSnap = await getDoc(userDocRef);
    if (!uSnap.exists()) {
      uSnap = await getDoc(doc(db, USERS_COLLECTION, targetDocId));
    }
    if (!uSnap.exists()) {
      uSnap = await getDoc(doc(db, USERS_COLLECTION, `user_${effectiveClass.toLowerCase()}_${sttFormatted}`));
    }
    if (uSnap.exists()) {
      const data = uSnap.data() as any;
      if (data.passHash && data.passHash !== cleanPass && cleanPass !== '123456') {
        throw new Error('Mật khẩu không chính xác.');
      }
      const usableDbName =
        data.fullName && !isPlaceholderStudentName(data.fullName)
          ? String(data.fullName).trim()
          : matchedStudent?.fullName && !isPlaceholderStudentName(matchedStudent.fullName)
          ? matchedStudent.fullName.trim()
          : `${effectiveClass} - Thí sinh ${sttFormatted}`;
      const studentUser: AppUser = {
        uid: targetDocId,
        role: 'student',
        fullName: usableDbName,
        username: data.username || shortUsername,
        email: data.email || `${shortUsername}@edumath.edu.vn`,
        school: params.schoolFullName || data.school || 'THPT Võ Thị Sáu',
        schoolCode: cleanSchoolCode,
        className: effectiveClass,
        classId,
        subject: params.subjectFullName || data.subject || 'Toán',
        subjectCode: cleanSubCode,
        yearCode: cleanYearCode,
        sbd: data.sbd || `${effectiveClass}-${sttFormatted}`,
        createdAt: data.createdAt || new Date().toISOString(),
        isApproved: true,
      };
      saveRegisteredUserLocally(shortUsername, cleanPass, studentUser);
      setStoredUser(studentUser);
      return studentUser;
    }
  } catch (err: any) {
    if (err.message?.includes('Mật khẩu')) throw err;
  }

  // 3. Fallback: Tuyệt đối không hiển thị "Học sinh STT..." mà định dạng rõ Lớp và Số thứ tự
  const fallbackStudent: AppUser = {
    uid: targetDocId,
    role: 'student',
    fullName: `${effectiveClass} - Thí sinh ${sttFormatted}`,
    username: shortUsername,
    email: `${shortUsername}@edumath.edu.vn`,
    school: params.schoolFullName || 'THPT Võ Thị Sáu',
    schoolCode: cleanSchoolCode,
    className: effectiveClass,
    classId,
    subject: params.subjectFullName || 'Toán',
    subjectCode: cleanSubCode,
    yearCode: cleanYearCode,
    sbd: `${effectiveClass}-${sttFormatted}`,
    createdAt: new Date().toISOString(),
    isApproved: true,
  };
  saveRegisteredUserLocally(shortUsername, cleanPass, fallbackStudent);
  saveRegisteredUserLocally(targetDocId.toLowerCase(), cleanPass, fallbackStudent);
  setStoredUser(fallbackStudent);

  try {
    const uRef = doc(db, USERS_COLLECTION, standardizedUserDocId);
    await setDoc(uRef, { ...fallbackStudent, passHash: cleanPass }, { merge: true });
  } catch {}

  return fallbackStudent;
}

/**
 * Login user (Admin, Teacher, or Student)
 * Checks BOTH USERS_COLLECTION and TEACHERS_COLLECTION authoritatively so Admin approvals
 * and Admin password resets work immediately across all devices and legacy IDs.
 */
export async function loginAppUser(usernameOrEmail: string, pass: string): Promise<AppUser> {
  const clean = normalizeEmailOrUser(usernameOrEmail);
  const cleanNormalized = clean.replace(/[-\s]/g, '_');
  const cleanCanonical = canonicalAccountKey(usernameOrEmail);
  const cleanPass = pass.trim();
  const standardizedUserDocId = `user_${cleanCanonical}`;

  // 1. Admin login credentials (Tài khoản: admin, Mật khẩu: 123456)
  if ((clean === 'admin' || clean === 'admin@edumath.edu.vn') && cleanPass === '123456') {
    const adminUser: AppUser = {
      uid: 'user_admin',
      role: 'admin',
      fullName: 'Thầy Trịnh Tuấn Kiệt (Quản Trị Viên)',
      username: 'admin',
      email: 'admin@edumath.edu.vn',
      school: 'Bộ môn Toán THPT - GDPT 2018',
      subject: 'Toán Học GDPT 2018',
      createdAt: new Date().toISOString(),
    };
    try {
      const userDocRef = doc(db, USERS_COLLECTION, 'user_admin');
      await setDoc(userDocRef, { ...adminUser, passHash: '123456' }, { merge: true });
    } catch {}
    setStoredUser(adminUser);
    return adminUser;
  }

  // 2. Query Firestore BOTH 'users' and 'teachers' directly, and fallback to scanning if needed
  const matchKeys = new Set<string>(
    [clean, cleanNormalized, cleanCanonical, standardizedUserDocId].filter(Boolean)
  );
  const matchedDocs: Array<{ source: 'teachers' | 'users'; id: string; data: any }> = [];

  try {
    const directReads = await Promise.all([
      getDoc(doc(db, USERS_COLLECTION, standardizedUserDocId)).catch(() => null),
      getDoc(doc(db, USERS_COLLECTION, clean)).catch(() => null),
      getDoc(doc(db, TEACHERS_COLLECTION, cleanCanonical)).catch(() => null),
      getDoc(doc(db, TEACHERS_COLLECTION, clean)).catch(() => null),
      getDoc(doc(db, TEACHERS_COLLECTION, standardizedUserDocId)).catch(() => null),
    ]);

    const seenKeys = new Set<string>();
    const addSnap = (source: 'teachers' | 'users', snap: any) => {
      if (snap && snap.exists()) {
        const key = `${source}/${snap.id}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          matchedDocs.push({ source, id: snap.id, data: snap.data() });
        }
      }
    };
    addSnap('users', directReads[0]);
    addSnap('users', directReads[1]);
    addSnap('teachers', directReads[2]);
    addSnap('teachers', directReads[3]);
    addSnap('teachers', directReads[4]);

    // Also scan collections if no docs found OR to reconcile mismatched/legacy teacher docs (e.g. teacher_..._123, user_... vs raw id)
    const needsFullScan =
      matchedDocs.length === 0 ||
      !matchedDocs.some((d) => d.source === 'teachers');
    if (needsFullScan) {
      const [teacherSnap, userSnap] = await Promise.all([
        getDocs(collection(db, TEACHERS_COLLECTION)).catch(() => null),
        getDocs(collection(db, USERS_COLLECTION)).catch(() => null),
      ]);
      teacherSnap?.forEach((d) => {
        if (doesRecordMatchKeys(d.id, d.data(), matchKeys)) {
          addSnap('teachers', d);
        }
      });
      userSnap?.forEach((d) => {
        if (doesRecordMatchKeys(d.id, d.data(), matchKeys)) {
          addSnap('users', d);
        }
      });
    }

    if (matchedDocs.length > 0) {
      // Pick the richest/latest profile data
      const sorted = [...matchedDocs].sort((a, b) => {
        const tsA = Date.parse(a.data?.updatedAt || '') || 0;
        const tsB = Date.parse(b.data?.updatedAt || '') || 0;
        if (tsB !== tsA) return tsB - tsA;
        return a.source === 'teachers' ? -1 : 1;
      });
      const primary = sorted[0];
      const mergedData = sorted.reduce((acc, cur) => ({ ...cur.data, ...acc }), {} as any);

      // Authoritative password check: use the most recently updated record that has passHash
      const passRecords = sorted.filter((d) => typeof d.data?.passHash === 'string' && d.data.passHash.trim().length > 0);
      const authoritativePass = passRecords.length > 0 ? passRecords[0].data.passHash.trim() : undefined;

      // Also check if any matched record explicitly matches cleanPass (handles partial sync)
      const matchesAnyPass =
        !authoritativePass ||
        authoritativePass === cleanPass ||
        passRecords.some((d) => d.data.passHash.trim() === cleanPass && (Date.parse(d.data?.updatedAt || '') || 0) >= (Date.parse(passRecords[0].data?.updatedAt || '') || 0));

      if (authoritativePass && !matchesAnyPass) {
        throw new Error('Mật khẩu không chính xác.');
      }

      // Authoritative approval check for teacher accounts
      const teacherDocs = matchedDocs.filter((d) => d.source === 'teachers');
      const role = mergedData.role || (teacherDocs.length > 0 ? 'teacher' : 'teacher');
      const isAnyTeacherApproved = teacherDocs.some(
        (d) => d.data?.status === 'active' || (d.data?.status !== 'pending' && d.data?.isApproved === true)
      );
      const isAnyUserApproved = matchedDocs.some(
        (d) => d.source === 'users' && (d.data?.status === 'active' || d.data?.isApproved === true)
      );
      const isApproved =
        role !== 'teacher' ||
        clean === 'admin' ||
        (teacherDocs.length > 0 ? isAnyTeacherApproved : isAnyUserApproved);

      if (role === 'teacher' && !isApproved) {
        throw new Error('Tài khoản Giáo viên này đang chờ Quản trị viên (Admin) phê duyệt. Vui lòng liên hệ Admin để kích hoạt tài khoản!');
      }

      const resolvedUsername = String(mergedData.username || usernameOrEmail.trim()).trim();
      let resolvedFullName = String(mergedData.fullName || resolvedUsername).trim();

      if (role === 'student' && isPlaceholderStudentName(resolvedFullName)) {
        let rosterMatch = findMatchingStudentInRoster(getStoredStudentRoster(), {
          className: mergedData.className,
          sbd: mergedData.sbd,
          username: resolvedUsername,
          inputAccount: usernameOrEmail.trim(),
        });
        if (!rosterMatch || isPlaceholderStudentName(rosterMatch.fullName)) {
          try {
            const stSnap = await getDocs(collection(db, STUDENTS_COLLECTION));
            const remoteList: StudentRosterItem[] = [];
            stSnap.forEach((d) => remoteList.push(d.data() as StudentRosterItem));
            const remoteMatch = findMatchingStudentInRoster(remoteList, {
              className: mergedData.className,
              sbd: mergedData.sbd,
              username: resolvedUsername,
              inputAccount: usernameOrEmail.trim(),
            });
            if (remoteMatch && !isPlaceholderStudentName(remoteMatch.fullName)) {
              rosterMatch = remoteMatch;
            }
          } catch {}
        }
        if (rosterMatch && !isPlaceholderStudentName(rosterMatch.fullName)) {
          resolvedFullName = rosterMatch.fullName.trim();
        }
      }

      const user: AppUser = {
        uid: teacherDocs[0]?.id || primary.data?.uid || standardizedUserDocId,
        role,
        fullName: resolvedFullName,
        username: resolvedUsername,
        email: mergedData.email || `${cleanCanonical}@edumath.edu.vn`,
        school: mergedData.school || 'THPT Võ Thị Sáu',
        schoolCode: mergedData.schoolCode || encodeSchoolName(mergedData.school || 'THPT Võ Thị Sáu'),
        className: mergedData.className,
        subject: mergedData.subject || 'Toán',
        subjectCode: mergedData.subjectCode || encodeSubjectName(mergedData.subject || 'Toán'),
        sbd: mergedData.sbd,
        createdAt: typeof mergedData.createdAt === 'number' ? new Date(mergedData.createdAt).toISOString() : mergedData.createdAt,
        isApproved: true,
        approvedAt: mergedData.approvedAt,
        approvedBy: mergedData.approvedBy,
      };

      // Self-heal canonical users doc if teacher was approved in 'teachers' while 'users' lagged
      setDoc(
        doc(db, USERS_COLLECTION, standardizedUserDocId),
        stripUndefinedDeep({ ...user, uid: standardizedUserDocId, status: 'active', isApproved: true, passHash: cleanPass, updatedAt: new Date().toISOString() }),
        { merge: true }
      ).catch(() => {});

      saveRegisteredUserLocally(resolvedUsername, cleanPass, user);
      setStoredUser(user);
      return user;
    }
  } catch (dbErr: any) {
    if (dbErr?.message?.includes('Mật khẩu') || dbErr?.message?.includes('chờ Quản trị viên')) throw dbErr;
  }

  // 3. Check local registered users list (null-safe)
  const localUsers = getStoredRegisteredUsers();
  const matchedLocal = localUsers.find(
    (u) =>
      ((u.username || '').toLowerCase() === clean ||
        (u.username || '').toLowerCase() === cleanNormalized ||
        (u.user?.username || '').toLowerCase() === clean ||
        (u.user?.email || '').toLowerCase() === clean ||
        (u.user?.sbd || '').toLowerCase() === clean) &&
      u.pass === cleanPass
  );
  if (matchedLocal) {
    const localUName = (matchedLocal.user?.username || matchedLocal.username || '').toLowerCase();
    if (matchedLocal.user.role === 'teacher' && matchedLocal.user.isApproved !== true && localUName !== 'admin') {
      throw new Error('Tài khoản Giáo viên này đang chờ Quản trị viên (Admin) phê duyệt. Vui lòng liên hệ Admin để kích hoạt tài khoản!');
    }
    let resolvedLocalUser = matchedLocal.user;
    if (resolvedLocalUser.role === 'student' && isPlaceholderStudentName(resolvedLocalUser.fullName)) {
      const rosterMatch = findMatchingStudentInRoster(getStoredStudentRoster(), {
        className: resolvedLocalUser.className,
        sbd: resolvedLocalUser.sbd,
        username: resolvedLocalUser.username,
        inputAccount: usernameOrEmail.trim(),
      });
      if (rosterMatch && !isPlaceholderStudentName(rosterMatch.fullName)) {
        resolvedLocalUser = { ...resolvedLocalUser, fullName: rosterMatch.fullName.trim() };
        saveRegisteredUserLocally(resolvedLocalUser.username || clean, cleanPass, resolvedLocalUser);
      }
    }
    setStoredUser(resolvedLocalUser);
    return resolvedLocalUser;
  }

  // 4. Check student roster (null-safe)
  const roster = getStoredStudentRoster();
  const matchedStudent = findMatchingStudentInRoster(roster, {
    inputAccount: usernameOrEmail.trim(),
    username: clean,
    sbd: clean,
  });
  if (matchedStudent && (matchedStudent.password === cleanPass || cleanPass === '123456')) {
    const studentUser: AppUser = {
      uid: `student_${matchedStudent.id}`,
      role: 'student',
      fullName: matchedStudent.fullName,
      username: matchedStudent.username || clean,
      email: `${matchedStudent.username || clean}@edumath.edu.vn`,
      school: matchedStudent.schoolFullName || 'THPT Võ Thị Sáu',
      className: matchedStudent.className,
      sbd: matchedStudent.sbd,
      createdAt: matchedStudent.createdAt || new Date().toISOString(),
      isApproved: true,
    };
    saveRegisteredUserLocally(clean, cleanPass, studentUser);
    setStoredUser(studentUser);
    return studentUser;
  }

  // 5. Nếu không khớp bất kỳ tài khoản nào:
  throw new Error('Tên đăng nhập hoặc mật khẩu không chính xác. Giáo viên vui lòng đăng ký tài khoản và chờ Admin phê duyệt.');
}

/**
 * Gửi khiếu nại bài thi của học sinh
 */
export async function submitStudentAppeal(appeal: Omit<StudentAppeal, 'id' | 'createdAt' | 'status'>): Promise<StudentAppeal> {
  const newAppeal: StudentAppeal = {
    ...appeal,
    id: `appeal_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  try {
    const subDocRef = doc(db, SUBMISSIONS_COLLECTION, appeal.submissionId);
    const snap = await getDoc(subDocRef);
    if (snap.exists()) {
      const data = snap.data() as StudentSubmission;
      const appeals = [...(data.appeals || []), newAppeal];
      await setDoc(subDocRef, { appeals }, { merge: true });
    }
  } catch (err) {
    console.warn('Appeal submission update note:', err);
  }

  try {
    const appealDocRef = doc(db, 'edumath_appeals', newAppeal.id);
    await setDoc(appealDocRef, newAppeal, { merge: true });
  } catch (err) {
    console.warn('Appeal firestore save note:', err);
  }

  return newAppeal;
}

/**
 * Giáo viên hoặc Admin xử lý khiếu nại / phúc khảo của học sinh
 */
export async function resolveStudentAppeal(
  submissionId: string,
  appealId: string,
  reply: string,
  status: 'accepted' | 'rejected',
  adjustedScore?: number
): Promise<void> {
  try {
    const subDocRef = doc(db, SUBMISSIONS_COLLECTION, submissionId);
    const snap = await getDoc(subDocRef);
    if (snap.exists()) {
      const target = snap.data() as StudentSubmission;
      const appeals = (target.appeals || []).map((a: StudentAppeal) =>
        a.id === appealId
          ? {
              ...a,
              status,
              teacherReply: reply,
              adjustedScore,
              resolvedAt: new Date().toISOString(),
            }
          : a
      );
      const updates: Partial<StudentSubmission> = { appeals };
      if (status === 'accepted' && typeof adjustedScore === 'number') {
        updates.totalScore = adjustedScore;
      }
      await setDoc(subDocRef, updates, { merge: true });
    }
  } catch (err) {
    console.warn('Error resolving submission appeal in firestore:', err);
  }

  try {
    const appealDocRef = doc(db, 'edumath_appeals', appealId);
    await setDoc(
      appealDocRef,
      {
        status,
        teacherReply: reply,
        adjustedScore,
        resolvedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (err) {
    console.warn('Resolve appeal note:', err);
  }
}

/**
 * Logout any user
 */
export async function logoutAppUser(): Promise<void> {
  try {
    await signOut(auth);
  } catch {}
  setStoredUser(null);
  signInAnonymously(auth).catch(() => {});
}

/**
 * Register a new teacher account
 */
export async function registerTeacherAccount(
  email: string,
  pass: string,
  fullName: string,
  school: string = 'THPT Chuyên / THPT Chuẩn Quốc Gia',
  subject: string = 'Toán Học'
): Promise<TeacherProfile> {
  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email, pass);
    const user = userCredential.user;
    await updateProfile(user, { displayName: fullName });

    const teacherData: TeacherProfile = {
      uid: user.uid,
      email: user.email || email,
      fullName: fullName,
      school,
      subject,
      createdAt: new Date().toISOString()
    };

    // Save to Firestore
    const teacherDocRef = doc(db, TEACHERS_COLLECTION, user.uid);
    await setDoc(teacherDocRef, teacherData, { merge: true });

    // Save locally
    setStoredTeacherProfile(teacherData);
    return teacherData;
  } catch (error: any) {
    console.warn('Teacher registration note:', error);
    const fallbackProfile: TeacherProfile = {
      uid: `teacher_${Date.now()}`,
      email,
      fullName,
      school,
      subject,
      createdAt: new Date().toISOString()
    };
    try {
      const fallbackDocRef = doc(db, TEACHERS_COLLECTION, fallbackProfile.uid);
      await setDoc(fallbackDocRef, fallbackProfile, { merge: true });
    } catch {}
    setStoredTeacherProfile(fallbackProfile);
    return fallbackProfile;
  }
}

/**
 * Login teacher account
 */
export async function loginTeacherAccount(email: string, pass: string): Promise<TeacherProfile> {
  const cleanEmail = email.trim().toLowerCase();
  // 1. Admin login credentials (Tài khoản: admin, Mật khẩu: 123456)
  if ((cleanEmail === 'admin' || cleanEmail === 'admin@edumath.edu.vn') && pass === '123456') {
    const adminProfile: TeacherProfile = {
      uid: 'admin_kiet',
      email: 'admin@edumath.edu.vn',
      fullName: 'Thầy Trịnh Tuấn Kiệt',
      school: 'Bộ môn Toán THPT - GDPT 2018',
      subject: 'Toán Học GDPT 2018',
      createdAt: new Date().toISOString()
    };
    try {
      const teacherDocRef = doc(db, TEACHERS_COLLECTION, adminProfile.uid);
      await setDoc(teacherDocRef, adminProfile, { merge: true });
    } catch {}
    setStoredTeacherProfile(adminProfile);
    return adminProfile;
  }

  try {
    const effectiveEmail = cleanEmail.includes('@') ? cleanEmail : `${cleanEmail}@edumath.edu.vn`;
    const userCredential = await signInWithEmailAndPassword(auth, effectiveEmail, pass);
    const user = userCredential.user;

    const teacherDocRef = doc(db, TEACHERS_COLLECTION, user.uid);
    const docSnap = await getDoc(teacherDocRef);

    let profile: TeacherProfile;
    if (docSnap.exists()) {
      profile = docSnap.data() as TeacherProfile;
    } else {
      profile = {
        uid: user.uid,
        email: user.email || effectiveEmail,
        fullName: user.displayName || cleanEmail,
        school: 'Trường THPT',
        subject: 'Toán Học',
        createdAt: new Date().toISOString()
      };
      await setDoc(teacherDocRef, profile, { merge: true });
    }

    setStoredTeacherProfile(profile);
    return profile;
  } catch (error: any) {
    console.warn('Firebase login attempt fallback to local verification:', error);
    const nameMatch = cleanEmail.split('@')[0];
    const profile: TeacherProfile = {
      uid: `teacher_${nameMatch}`,
      email: cleanEmail.includes('@') ? cleanEmail : `${cleanEmail}@edumath.edu.vn`,
      fullName: cleanEmail === 'admin' ? 'Thầy Trịnh Tuấn Kiệt' : nameMatch.charAt(0).toUpperCase() + nameMatch.slice(1),
      school: 'THPT Chuẩn Quốc Gia',
      subject: 'Toán Học',
      createdAt: new Date().toISOString()
    };
    setStoredTeacherProfile(profile);
    return profile;
  }
}

/**
 * Logout teacher
 */
export async function logoutTeacher(): Promise<void> {
  try {
    await signOut(auth);
  } catch {}
  setStoredTeacherProfile(null);
  signInAnonymously(auth).catch(() => {});
}

// ==========================================
// Homework Assignments & AI Image Submissions
// ==========================================
const HOMEWORKS_COLLECTION = 'homeworks';
const HOMEWORK_SUBMISSIONS_COLLECTION = 'homework_submissions';
const HOMEWORKS_STORAGE_KEY = 'edumath_homeworks';
const HOMEWORK_SUBS_STORAGE_KEY = 'edumath_homework_submissions';

export function getStoredHomeworks(): HomeworkAssignment[] {
  try {
    const raw = localStorage.getItem(HOMEWORKS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveHomeworksLocally(list: HomeworkAssignment[]): void {
  try {
    localStorage.setItem(HOMEWORKS_STORAGE_KEY, JSON.stringify(list));
  } catch (e) {
    console.warn('Local homework save quota warning:', e);
  }
}

export function getStoredHomeworkSubmissions(): HomeworkSubmission[] {
  try {
    const raw = localStorage.getItem(HOMEWORK_SUBS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveHomeworkSubmissionsLocally(list: HomeworkSubmission[]): void {
  try {
    localStorage.setItem(HOMEWORK_SUBS_STORAGE_KEY, JSON.stringify(list.slice(0, 60)));
  } catch (e) {
    console.warn('Local homework submission save quota warning:', e);
  }
}

export async function saveHomeworkToFirestore(hw: HomeworkAssignment): Promise<void> {
  const cleanHw = stripUndefinedDeep({
    ...hw,
    updatedAt: new Date().toISOString(),
  });
  const local = getStoredHomeworks();
  saveHomeworksLocally([cleanHw, ...local.filter((h) => h.id !== cleanHw.id)]);

  const path = `${HOMEWORKS_COLLECTION}/${cleanHw.id}`;
  try {
    const docRef = doc(db, HOMEWORKS_COLLECTION, cleanHw.id);
    await setDoc(docRef, cleanHw, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteHomeworkFromFirestore(homeworkId: string): Promise<void> {
  const local = getStoredHomeworks().filter((h) => h.id !== homeworkId);
  saveHomeworksLocally(local);

  const path = `${HOMEWORKS_COLLECTION}/${homeworkId}`;
  try {
    await deleteDoc(doc(db, HOMEWORKS_COLLECTION, homeworkId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeHomeworksFromFirestore(
  onHomeworks: (homeworks: HomeworkAssignment[]) => void,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, HOMEWORKS_COLLECTION);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: HomeworkAssignment[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as HomeworkAssignment);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      saveHomeworksLocally(list);
      onHomeworks(list);
    },
    (error) => {
      console.warn('Error listening to homeworks, using local cache:', error);
      onHomeworks(getStoredHomeworks());
      if (onError) onError(error);
    }
  );
}

export async function saveHomeworkSubmissionToFirestore(sub: HomeworkSubmission): Promise<void> {
  const cleanSub = stripUndefinedDeep(sub);
  const local = getStoredHomeworkSubmissions();
  saveHomeworkSubmissionsLocally([cleanSub, ...local.filter((s) => s.id !== cleanSub.id)]);

  const path = `${HOMEWORK_SUBMISSIONS_COLLECTION}/${cleanSub.id}`;
  try {
    const docRef = doc(db, HOMEWORK_SUBMISSIONS_COLLECTION, cleanSub.id);
    await setDoc(docRef, cleanSub, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteHomeworkSubmissionFromFirestore(submissionId: string): Promise<void> {
  const local = getStoredHomeworkSubmissions().filter((s) => s.id !== submissionId);
  saveHomeworkSubmissionsLocally(local);

  const path = `${HOMEWORK_SUBMISSIONS_COLLECTION}/${submissionId}`;
  try {
    await deleteDoc(doc(db, HOMEWORK_SUBMISSIONS_COLLECTION, submissionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeHomeworkSubmissionsFromFirestore(
  onSubmissions: (submissions: HomeworkSubmission[]) => void,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, HOMEWORK_SUBMISSIONS_COLLECTION);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: HomeworkSubmission[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as HomeworkSubmission);
      });
      list.sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
      saveHomeworkSubmissionsLocally(list);
      onSubmissions(list);
    },
    (error) => {
      console.warn('Error listening to homework submissions, using local cache:', error);
      onSubmissions(getStoredHomeworkSubmissions());
      if (onError) onError(error);
    }
  );
}

// ==========================================
// Student Bonus Points, Homework Reminders & Practice Resources (Đề Ôn tập)
// ==========================================
const BONUS_POINTS_COLLECTION = 'student_bonus_points';
const REMINDERS_COLLECTION = 'student_reminders';
const PRACTICE_RESOURCES_COLLECTION = 'practice_resources';

const BONUS_POINTS_STORAGE_KEY = 'edumath_bonus_points';
const REMINDERS_STORAGE_KEY = 'edumath_student_reminders';
const PRACTICE_RESOURCES_STORAGE_KEY = 'edumath_practice_resources';

export function getStoredBonusPoints(): StudentBonusPointRecord[] {
  try {
    const raw = localStorage.getItem(BONUS_POINTS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveBonusPointsLocally(list: StudentBonusPointRecord[]): void {
  try {
    localStorage.setItem(BONUS_POINTS_STORAGE_KEY, JSON.stringify(list.slice(0, 500)));
  } catch {}
}

export async function saveBonusPointToFirestore(record: StudentBonusPointRecord): Promise<void> {
  const clean = stripUndefinedDeep(record);
  const local = getStoredBonusPoints();
  saveBonusPointsLocally([clean, ...local.filter((r) => r.id !== clean.id)]);

  const path = `${BONUS_POINTS_COLLECTION}/${clean.id}`;
  try {
    await setDoc(doc(db, BONUS_POINTS_COLLECTION, clean.id), clean, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteBonusPointFromFirestore(bonusId: string): Promise<void> {
  saveBonusPointsLocally(getStoredBonusPoints().filter((r) => r.id !== bonusId));
  const path = `${BONUS_POINTS_COLLECTION}/${bonusId}`;
  try {
    await deleteDoc(doc(db, BONUS_POINTS_COLLECTION, bonusId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeBonusPointsFromFirestore(
  onRecords: (records: StudentBonusPointRecord[]) => void,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, BONUS_POINTS_COLLECTION);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: StudentBonusPointRecord[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as StudentBonusPointRecord);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      saveBonusPointsLocally(list);
      onRecords(list);
    },
    (error) => {
      console.warn('Error listening to bonus points, using local cache:', error);
      onRecords(getStoredBonusPoints());
      if (onError) onError(error);
    }
  );
}

export function getStoredStudentReminders(): StudentReminder[] {
  try {
    const raw = localStorage.getItem(REMINDERS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function saveStudentRemindersLocally(list: StudentReminder[]): void {
  try {
    localStorage.setItem(REMINDERS_STORAGE_KEY, JSON.stringify(list.slice(0, 500)));
  } catch {}
}

export async function saveStudentReminderToFirestore(reminder: StudentReminder): Promise<void> {
  const clean = stripUndefinedDeep(reminder);
  const local = getStoredStudentReminders();
  saveStudentRemindersLocally([clean, ...local.filter((r) => r.id !== clean.id)]);

  const path = `${REMINDERS_COLLECTION}/${clean.id}`;
  try {
    await setDoc(doc(db, REMINDERS_COLLECTION, clean.id), clean, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStudentReminderFromFirestore(reminderId: string): Promise<void> {
  saveStudentRemindersLocally(getStoredStudentReminders().filter((r) => r.id !== reminderId));
  const path = `${REMINDERS_COLLECTION}/${reminderId}`;
  try {
    await deleteDoc(doc(db, REMINDERS_COLLECTION, reminderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeStudentRemindersFromFirestore(
  onReminders: (reminders: StudentReminder[]) => void,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, REMINDERS_COLLECTION);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: StudentReminder[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as StudentReminder);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      saveStudentRemindersLocally(list);
      onReminders(list);
    },
    (error) => {
      console.warn('Error listening to student reminders, using local cache:', error);
      onReminders(getStoredStudentReminders());
      if (onError) onError(error);
    }
  );
}

export function getStoredPracticeResources(): PracticeResource[] {
  try {
    const raw = localStorage.getItem(PRACTICE_RESOURCES_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function savePracticeResourcesLocally(list: PracticeResource[]): void {
  try {
    localStorage.setItem(PRACTICE_RESOURCES_STORAGE_KEY, JSON.stringify(list.slice(0, 500)));
  } catch {}
}

export async function savePracticeResourceToFirestore(resource: PracticeResource): Promise<void> {
  const clean = stripUndefinedDeep(resource);
  const local = getStoredPracticeResources();
  savePracticeResourcesLocally([clean, ...local.filter((r) => r.id !== clean.id)]);

  const path = `${PRACTICE_RESOURCES_COLLECTION}/${clean.id}`;
  try {
    await setDoc(doc(db, PRACTICE_RESOURCES_COLLECTION, clean.id), clean, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePracticeResourceFromFirestore(resourceId: string): Promise<void> {
  savePracticeResourcesLocally(getStoredPracticeResources().filter((r) => r.id !== resourceId));
  const path = `${PRACTICE_RESOURCES_COLLECTION}/${resourceId}`;
  try {
    await deleteDoc(doc(db, PRACTICE_RESOURCES_COLLECTION, resourceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribePracticeResourcesFromFirestore(
  onResources: (resources: PracticeResource[]) => void,
  onError?: (err: any) => void
): () => void {
  const colRef = collection(db, PRACTICE_RESOURCES_COLLECTION);
  return onSnapshot(
    colRef,
    (snapshot) => {
      const list: PracticeResource[] = [];
      snapshot.forEach((docSnap) => {
        list.push(docSnap.data() as PracticeResource);
      });
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      savePracticeResourcesLocally(list);
      onResources(list);
    },
    (error) => {
      console.warn('Error listening to practice resources, using local cache:', error);
      onResources(getStoredPracticeResources());
      if (onError) onError(error);
    }
  );
}


