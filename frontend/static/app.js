const API_BASE = "http://127.0.0.1:5000";
const STORAGE_KEYS = { token: "medisync_token", legacyToken: "access_token", user: "medisync_user" };
const ROUTE_TO_VIEW = { "/": "login", "/register": "register", "/admin": "admin", "/doctor": "doctor", "/patient": "patient", "/booking": "booking", "/history": "history" };
const MORNING_SLOT = { start: "09:00", end: "12:00", label: "Morning" };
const EVENING_SLOT = { start: "16:00", end: "21:00", label: "Evening" };

const normalizePath = (pathname) => (!pathname || pathname === "/" ? "/" : pathname.replace(/\/+$/, ""));
const currentPath = normalizePath(window.location.pathname);
const toLocalIsoDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
const buildNextSevenDays = () => {
    const days = [];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (let i = 0; i < 7; i += 1) {
        const d = new Date(today);
        d.setDate(today.getDate() + i);
        days.push({ value: toLocalIsoDate(d), label: d.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" }) });
    }
    return days;
};
const emptyDoctorForm = () => ({ id: null, username: "", email: "", password: "", name: "", department_id: "", specialization: "", experience_years: "" });
const emptyHistoryForm = () => ({ visitType: "", testDone: "", diagnosis: "", prescription: "", medicines: "", extraNotes: "" });
const emptyBookingForm = () => ({ doctor_id: "", date: "", time: "" });
const createAvailabilitySlot = () => ({ start: "09:00", end: "12:00" });
const buildDoctorAvailabilityDays = (rows = []) => {
    const grouped = rows.reduce((acc, row) => {
        if (!row.is_available) return acc;
        if (!acc[row.date]) acc[row.date] = [];
        acc[row.date].push({ id: row.id || null, start: row.start_time, end: row.end_time });
        return acc;
    }, {});
    return buildNextSevenDays().map((day) => ({ date: day.value, label: day.label, slots: grouped[day.value] ? grouped[day.value].map((slot) => ({ ...slot })) : [] }));
};
const parseStructuredNotes = (notes = "") => {
    const parsed = { visitType: "", testDone: "", medicines: "", extraNotes: "" };
    const extra = [];
    notes.split(/\r?\n/).forEach((line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        const idx = trimmed.indexOf(":");
        if (idx === -1) { extra.push(trimmed); return; }
        const key = trimmed.slice(0, idx).trim().toLowerCase();
        const value = trimmed.slice(idx + 1).trim();
        if (key === "visit type") parsed.visitType = value;
        else if (key === "test") parsed.testDone = value;
        else if (key === "medicines") parsed.medicines = value;
        else if (key === "clinical notes" || key === "notes") parsed.extraNotes = value;
        else extra.push(trimmed);
    });
    if (!parsed.extraNotes && extra.length) parsed.extraNotes = extra.join(" ");
    return parsed;
};
const buildStructuredNotes = (form) => {
    const lines = [];
    if (form.visitType) lines.push(`Visit Type: ${form.visitType}`);
    if (form.testDone) lines.push(`Test: ${form.testDone}`);
    if (form.medicines) lines.push(`Medicines: ${form.medicines}`);
    if (form.extraNotes) lines.push(`Clinical Notes: ${form.extraNotes}`);
    return lines.join("\n");
};
const enrichHistoryRows = (appointments = []) => appointments.map((appointment) => {
    const details = parseStructuredNotes(appointment?.treatment?.notes || "");
    return { ...appointment, visitType: details.visitType || appointment.status || "-", testDone: details.testDone || "-", medicines: details.medicines || "-", diagnosis: appointment?.treatment?.diagnosis || "-", prescription: appointment?.treatment?.prescription || "-" };
});
const parseLocalDate = (dateString, timeString = "00:00") => {
    if (!dateString || !timeString) return null;
    const [year, month, day] = String(dateString).split("-").map(Number);
    const [hour, minute] = String(timeString).split(":").map(Number);
    if ([year, month, day, hour, minute].some((value) => Number.isNaN(value))) return null;
    return new Date(year, month - 1, day, hour, minute);
};
const parseLocalTime = (timeString) => {
    if (!timeString) return null;
    const [hour, minute] = String(timeString).split(":").map(Number);
    if ([hour, minute].some((value) => Number.isNaN(value))) return null;
    return new Date(2000, 0, 1, hour, minute);
};
const slotEndsInFuture = (slot) => !!(slot && slot.date && slot.end_time) && parseLocalDate(slot.date, slot.end_time) > new Date();
const groupAvailabilitySlots = (slots = []) => slots.reduce((acc, slot) => {
    if (!slotEndsInFuture(slot)) return acc;
    if (!acc[slot.date]) acc[slot.date] = [];
    acc[slot.date].push(slot);
    return acc;
}, {});
const buildAppointmentDateTime = (dateValue, timeValue) => parseLocalDate(dateValue, timeValue);
const appointmentOutcomeLabel = (appointment) => {
    if (appointment?.result === "successful") return "Successful";
    if (appointment?.status === "Cancelled" || appointment?.result === "cancelled") return "Cancelled";
    if (appointment?.result === "unsuccessful") return "Unsuccessful";
    return appointment?.status === "Completed" ? "Successful" : "Scheduled";
};
const appointmentOutcomeClass = (appointment) => {
    if (appointment?.result === "successful") return "text-bg-success";
    if (appointment?.status === "Cancelled" || appointment?.result === "cancelled") return "text-bg-secondary";
    if (appointment?.result === "unsuccessful") return "text-bg-danger";
    return "text-bg-light";
};
const canViewAppointmentHistory = (appointment) => appointment?.result === "successful" || (appointment?.status === "Completed" && appointment?.result !== "unsuccessful");
const sortAppointmentsByLatest = (appointments = []) => [...appointments].sort((left, right) => {
    const leftAt = buildAppointmentDateTime(left.date, left.time);
    const rightAt = buildAppointmentDateTime(right.date, right.time);
    return (rightAt ? rightAt.getTime() : 0) - (leftAt ? leftAt.getTime() : 0);
});
const getStoredToken = () => localStorage.getItem(STORAGE_KEYS.token) || localStorage.getItem(STORAGE_KEYS.legacyToken) || "";
const getStoredUser = () => { const raw = localStorage.getItem(STORAGE_KEYS.user); if (!raw) return null; try { return JSON.parse(raw); } catch (_error) { return null; } };
const saveSession = (payload) => { localStorage.setItem(STORAGE_KEYS.token, payload.access_token); localStorage.setItem(STORAGE_KEYS.legacyToken, payload.access_token); localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(payload.user)); };
const saveStoredUser = (user) => { localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(user)); };
const clearSession = () => { localStorage.removeItem(STORAGE_KEYS.token); localStorage.removeItem(STORAGE_KEYS.legacyToken); localStorage.removeItem(STORAGE_KEYS.user); };
const extractError = (error) => error?.response?.data?.message || "Request failed.";
const apiRequest = (token, method, path, options = {}) => {
    const config = { method, url: `${API_BASE}/api${path}`, headers: {} };
    if (token && options.auth !== false) config.headers.Authorization = `Bearer ${token}`;
    if (options.params) config.params = options.params;
    if (options.data) config.data = options.data;
    return axios(config);
};

const LoginView = {
    props: ["loading", "form"],
    emits: ["submit-login", "show-register"],
    template: `
        <div class="row justify-content-center mt-5">
            <div class="col-12 col-md-6 col-lg-4">
                <div class="card shadow-sm"><div class="card-body p-4">
                    <h2 class="h4 text-center mb-4">Login</h2>
                    <form @submit.prevent="$emit('submit-login', form)" class="d-grid gap-3">
                        <div><label class="form-label">Username</label><input v-model.trim="form.username" type="text" class="form-control" required></div>
                        <div><label class="form-label">Password</label><input v-model="form.password" type="password" class="form-control" required></div>
                        <button type="submit" class="btn btn-primary" :disabled="loading">{{ loading ? 'Signing in...' : 'Login' }}</button>
                    </form>
                    <div class="text-center mt-3"><span class="text-muted">Do not have an account?</span><button type="button" class="btn btn-link p-0 ms-1" @click="$emit('show-register')">Register</button></div>
                </div></div>
            </div>
        </div>
    `,
};

const RegisterView = {
    props: ["loading", "form"],
    emits: ["submit-register", "show-login"],
    template: `
        <div class="row justify-content-center mt-5">
            <div class="col-12 col-md-8 col-lg-5">
                <div class="card shadow-sm"><div class="card-body p-4">
                    <h2 class="h4 text-center mb-4">Register</h2>
                    <form @submit.prevent="$emit('submit-register', form)" class="row g-3">
                        <div class="col-12"><label class="form-label">Username</label><input v-model.trim="form.username" type="text" class="form-control" required></div>
                        <div class="col-12"><label class="form-label">Password</label><input v-model="form.password" type="password" class="form-control" required></div>
                        <div class="col-12"><label class="form-label">Name</label><input v-model.trim="form.name" type="text" class="form-control" required></div>
                        <div class="col-md-4"><label class="form-label">Age</label><input v-model="form.age" type="number" min="0" class="form-control" required></div>
                        <div class="col-md-8"><label class="form-label">Contact</label><input v-model.trim="form.contact" type="text" class="form-control" required></div>
                        <div class="col-12"><label class="form-label">Email</label><input v-model.trim="form.email" type="email" class="form-control" placeholder="Optional"></div>
                        <div class="col-12"><button type="submit" class="btn btn-primary w-100" :disabled="loading">{{ loading ? 'Creating account...' : 'Register' }}</button></div>
                    </form>
                    <div class="text-center mt-3"><span class="text-muted">Already have an account?</span><button type="button" class="btn btn-link p-0 ms-1" @click="$emit('show-login')">Login</button></div>
                </div></div>
            </div>
        </div>
    `,
};
const AdminView = {
    props: ["loading", "adminState", "formatDateTime"],
    emits: ["logout", "run-search", "open-create-doctor", "save-doctor", "close-doctor-modal", "edit-doctor", "toggle-blacklist", "deactivate-patient", "open-history", "close-history", "open-appointment-history", "close-appointment-history", "open-blacklist-reason", "close-blacklist-reason"],
    computed: {
        pageSize() { return 5; },
        patientUsersAll() { return (this.adminState.users || []).filter((user) => user.role === "patient" && user.is_active !== false); },
        blacklistedDoctorsAll() {
            return (this.adminState.users || [])
                .filter((user) => user.role === "doctor" && user.is_blacklisted && user.profile)
                .sort((left, right) => {
                    const leftName = (left.profile?.name || left.username || "").toLowerCase();
                    const rightName = (right.profile?.name || right.username || "").toLowerCase();
                    return leftName.localeCompare(rightName);
                });
        },
        activeDoctorsAll() {
            const blacklistedUserIds = new Set(this.blacklistedDoctorsAll.map((user) => user.id));
            return (this.adminState.doctors || []).filter((doctor) => !blacklistedUserIds.has(doctor.user_id));
        },
        activeSearchDoctorsAll() {
            const blacklistedUserIds = new Set(this.blacklistedDoctorsAll.map((user) => user.id));
            return (this.adminState.search.results.doctors || []).filter((doctor) => !blacklistedUserIds.has(doctor.user_id));
        },
        pagedDoctors() { return this.paginateItems(this.activeDoctorsAll, this.adminState.pagination.doctors); },
        pagedPatients() { return this.paginateItems(this.patientUsersAll, this.adminState.pagination.patients); },
        pagedAppointments() { return this.paginateItems(this.adminState.appointments || [], this.adminState.pagination.appointments); },
        pagedSearchDoctors() { return this.paginateItems(this.activeSearchDoctorsAll, this.adminState.pagination.searchDoctors); },
        pagedSearchPatients() { return this.paginateItems(this.adminState.search.results.patients || [], this.adminState.pagination.searchPatients); },
        pagedBlacklistedDoctors() { return this.paginateItems(this.blacklistedDoctorsAll, this.adminState.pagination.blacklistedDoctors); },
    },
    methods: {
        paginateItems(items, page) {
            const currentPage = Math.max(1, page || 1);
            const start = (currentPage - 1) * this.pageSize;
            return items.slice(start, start + this.pageSize);
        },
        totalPages(items) {
            return Math.max(1, Math.ceil(items.length / this.pageSize));
        },
        pageSummary(items, page) {
            if (!items.length) return "0 of 0";
            const currentPage = Math.min(Math.max(1, page || 1), this.totalPages(items));
            const start = (currentPage - 1) * this.pageSize + 1;
            const end = Math.min(currentPage * this.pageSize, items.length);
            return `${start}-${end} of ${items.length}`;
        },
        previousPage(section, items) {
            const currentPage = this.adminState.pagination[section] || 1;
            this.adminState.pagination[section] = Math.max(1, Math.min(currentPage - 1, this.totalPages(items)));
        },
        nextPage(section, items) {
            const currentPage = this.adminState.pagination[section] || 1;
            this.adminState.pagination[section] = Math.max(1, Math.min(currentPage + 1, this.totalPages(items)));
        },
        appointmentOutcomeLabel(appointment) {
            return appointmentOutcomeLabel(appointment);
        },
        appointmentOutcomeClass(appointment) {
            return appointmentOutcomeClass(appointment);
        },
        canViewAppointmentHistory(appointment) {
            return canViewAppointmentHistory(appointment);
        },
    },
    template: `
        <div class="d-grid gap-4">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-3">
                <div><h1 class="h3 mb-1">Admin Dashboard</h1><p class="text-muted mb-0">Manage doctors, patients, appointments, and search records.</p></div>
                <div class="d-flex gap-2"><input v-model.trim="adminState.search.query" type="text" class="form-control" placeholder="Search doctors or patients" @keyup.enter="$emit('run-search')"><button type="button" class="btn btn-outline-primary" @click="$emit('run-search')">Search</button><button type="button" class="btn btn-outline-secondary" @click="$emit('logout')">Logout</button></div>
            </div>
            <div v-if="adminState.search.query" class="card shadow-sm">
                <div class="card-header bg-white"><h2 class="h5 mb-0">Search Results</h2></div>
                <div class="card-body">
                    <div class="row g-4">
                        <div class="col-lg-6">
                            <h3 class="h6">Doctors</h3>
                            <ul class="list-group">
                                <li v-if="!activeSearchDoctorsAll.length" class="list-group-item text-muted">No doctors found.</li>
                                <li v-for="doctor in pagedSearchDoctors" :key="'search-doctor-' + doctor.id" class="list-group-item d-flex justify-content-between align-items-center gap-3">
                                    <div><div class="fw-semibold">{{ doctor.name }}</div><small class="text-muted">{{ doctor.specialization }}</small></div>
                                    <div class="d-flex gap-2"><button type="button" class="btn btn-outline-primary btn-sm" @click="$emit('edit-doctor', doctor)">Edit</button><button type="button" class="btn btn-outline-secondary btn-sm" @click="$emit('toggle-blacklist', doctor.user_id)">Blacklist</button></div>
                                </li>
                            </ul>
                            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-3">
                                <small class="text-muted">Showing {{ pageSummary(activeSearchDoctorsAll, adminState.pagination.searchDoctors) }}</small>
                                <div class="d-flex gap-2">
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.searchDoctors <= 1" @click="previousPage('searchDoctors', activeSearchDoctorsAll)">Previous</button>
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.searchDoctors >= totalPages(activeSearchDoctorsAll)" @click="nextPage('searchDoctors', activeSearchDoctorsAll)">Next</button>
                                </div>
                            </div>
                        </div>
                        <div class="col-lg-6">
                            <h3 class="h6">Patients</h3>
                            <ul class="list-group">
                                <li v-if="!(adminState.search.results.patients || []).length" class="list-group-item text-muted">No patients found.</li>
                                <li v-for="patient in pagedSearchPatients" :key="'search-patient-' + patient.id" class="list-group-item d-flex justify-content-between align-items-center gap-3">
                                    <div><div class="fw-semibold">{{ patient.name || patient.username }}</div><small class="text-muted">ID #{{ patient.id }} • {{ patient.contact || patient.username }}</small></div>
                                    <div class="d-flex gap-2"><button type="button" class="btn btn-outline-secondary btn-sm" @click="$emit('toggle-blacklist', patient.user_id || patient.id)">Blacklist</button><button type="button" class="btn btn-outline-danger btn-sm" @click="$emit('deactivate-patient', patient.id)">Remove</button></div>
                                </li>
                            </ul>
                            <div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-3">
                                <small class="text-muted">Showing {{ pageSummary(adminState.search.results.patients || [], adminState.pagination.searchPatients) }}</small>
                                <div class="d-flex gap-2">
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.searchPatients <= 1" @click="previousPage('searchPatients', adminState.search.results.patients || [])">Previous</button>
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.searchPatients >= totalPages(adminState.search.results.patients || [])" @click="nextPage('searchPatients', adminState.search.results.patients || [])">Next</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            <div class="card shadow-sm">
                <div class="card-header bg-white d-flex justify-content-between align-items-center"><h2 class="h5 mb-0">Registered Doctors</h2><button type="button" class="btn btn-primary btn-sm" @click="$emit('open-create-doctor')">Create Doctor</button></div>
                <div class="table-responsive">
                    <table class="table mb-0">
                        <thead class="table-light"><tr><th>Name</th><th>Department</th><th>Specialization</th><th>Actions</th></tr></thead>
                        <tbody>
                            <tr v-if="!activeDoctorsAll.length"><td colspan="4" class="text-center text-muted py-4">No active doctors found.</td></tr>
                            <tr v-for="doctor in pagedDoctors" :key="doctor.id"><td>{{ doctor.name }}</td><td>{{ doctor.department_name || (doctor.department ? doctor.department.name : '-') }}</td><td>{{ doctor.specialization }}</td><td class="d-flex gap-2 flex-wrap"><button type="button" class="btn btn-outline-primary btn-sm" @click="$emit('edit-doctor', doctor)">Edit</button><button v-if="doctor.user_id" type="button" class="btn btn-outline-secondary btn-sm" @click="$emit('toggle-blacklist', doctor.user_id)">Blacklist</button></td></tr>
                        </tbody>
                    </table>
                </div>
                <div class="card-footer bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <small class="text-muted">Showing {{ pageSummary(activeDoctorsAll, adminState.pagination.doctors) }}</small>
                    <div class="d-flex gap-2">
                        <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.doctors <= 1" @click="previousPage('doctors', activeDoctorsAll)">Previous</button>
                        <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.doctors >= totalPages(activeDoctorsAll)" @click="nextPage('doctors', activeDoctorsAll)">Next</button>
                    </div>
                </div>
            </div>
            <div class="card shadow-sm">
                <div class="card-header bg-white"><h2 class="h5 mb-0">Registered Patients</h2></div>
                <div class="table-responsive">
                    <table class="table mb-0">
                        <thead class="table-light"><tr><th>Patient ID</th><th>Name</th><th>Username</th><th>Contact</th><th>Actions</th></tr></thead>
                        <tbody>
                            <tr v-if="!patientUsersAll.length"><td colspan="5" class="text-center text-muted py-4">No patients found.</td></tr>
                            <tr v-for="user in pagedPatients" :key="user.id"><td>{{ user.profile ? user.profile.id : '-' }}</td><td>{{ user.profile ? user.profile.name : user.username }}</td><td>{{ user.username }}</td><td>{{ user.profile ? user.profile.contact : '-' }}</td><td class="d-flex gap-2 flex-wrap"><button type="button" class="btn btn-outline-secondary btn-sm" @click="$emit('toggle-blacklist', user.id)">Blacklist</button><button type="button" class="btn btn-outline-danger btn-sm" @click="$emit('deactivate-patient', user.profile ? user.profile.id : null)">Remove</button></td></tr>
                        </tbody>
                    </table>
                </div>
                <div class="card-footer bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <small class="text-muted">Showing {{ pageSummary(patientUsersAll, adminState.pagination.patients) }}</small>
                    <div class="d-flex gap-2">
                        <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.patients <= 1" @click="previousPage('patients', patientUsersAll)">Previous</button>
                        <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.patients >= totalPages(patientUsersAll)" @click="nextPage('patients', patientUsersAll)">Next</button>
                    </div>
                </div>
            </div>
            <div class="card shadow-sm">
                <div class="card-header bg-white"><h2 class="h5 mb-0">Appointments</h2></div>
                <div class="table-responsive">
                    <table class="table mb-0">
                        <thead class="table-light"><tr><th>Patient</th><th>Doctor</th><th>Department</th><th>Date + Time</th><th>Status</th><th>Actions</th></tr></thead>
                        <tbody>
                            <tr v-if="!adminState.appointments.length"><td colspan="6" class="text-center text-muted py-4">No appointments found.</td></tr>
                            <tr v-for="appointment in pagedAppointments" :key="appointment.id"><td>{{ appointment.patient_name || (appointment.patient ? appointment.patient.name : '-') }}</td><td>{{ appointment.doctor_name || (appointment.doctor ? appointment.doctor.name : '-') }}</td><td>{{ appointment.department_name || (appointment.doctor && appointment.doctor.department ? appointment.doctor.department.name : '-') }}</td><td>{{ formatDateTime(appointment.date, appointment.time) }}</td><td><span class="badge" :class="appointmentOutcomeClass(appointment)">{{ appointmentOutcomeLabel(appointment) }}</span></td><td class="d-flex gap-2 flex-wrap"><button type="button" class="btn btn-outline-primary btn-sm" @click="$emit('open-history', appointment)">Patient History</button><button v-if="canViewAppointmentHistory(appointment)" type="button" class="btn btn-outline-secondary btn-sm" @click="$emit('open-appointment-history', appointment)">Appointment History</button><span v-else class="text-muted small align-self-center">Not done yet</span></td></tr>
                        </tbody>
                    </table>
                </div>
                <div class="card-footer bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <small class="text-muted">Showing {{ pageSummary(adminState.appointments || [], adminState.pagination.appointments) }}</small>
                    <div class="d-flex gap-2">
                        <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.appointments <= 1" @click="previousPage('appointments', adminState.appointments || [])">Previous</button>
                        <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.appointments >= totalPages(adminState.appointments || [])" @click="nextPage('appointments', adminState.appointments || [])">Next</button>
                    </div>
                </div>
            </div>
            <div class="card shadow-sm">
                <div class="card-header bg-white"><h2 class="h5 mb-0">Previously Blacklisted Doctors</h2></div>
                <div class="table-responsive">
                    <table class="table mb-0">
                        <thead class="table-light"><tr><th>Name</th><th>Username</th><th>Department</th><th>Actions</th></tr></thead>
                        <tbody>
                            <tr v-if="!blacklistedDoctorsAll.length"><td colspan="4" class="text-center text-muted py-4">No blacklisted doctors found.</td></tr>
                            <tr v-for="doctorUser in pagedBlacklistedDoctors" :key="'blacklisted-doctor-' + doctorUser.id"><td>{{ doctorUser.profile ? doctorUser.profile.name : doctorUser.username }}</td><td>{{ doctorUser.username }}</td><td>{{ doctorUser.profile && doctorUser.profile.department ? doctorUser.profile.department.name : '-' }}</td><td><button type="button" class="btn btn-outline-secondary btn-sm" @click="$emit('open-blacklist-reason', doctorUser)">View</button></td></tr>
                        </tbody>
                    </table>
                </div>
                <div class="card-footer bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <small class="text-muted">Showing {{ pageSummary(blacklistedDoctorsAll, adminState.pagination.blacklistedDoctors) }}</small>
                    <div class="d-flex gap-2">
                        <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.blacklistedDoctors <= 1" @click="previousPage('blacklistedDoctors', blacklistedDoctorsAll)">Previous</button>
                        <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="adminState.pagination.blacklistedDoctors >= totalPages(blacklistedDoctorsAll)" @click="nextPage('blacklistedDoctors', blacklistedDoctorsAll)">Next</button>
                    </div>
                </div>
            </div>
            <div v-if="adminState.showDoctorModal" class="modal fade show d-block" tabindex="-1" style="background: rgba(0,0,0,0.5);"><div class="modal-dialog modal-dialog-centered"><div class="modal-content"><div class="modal-header"><h2 class="modal-title fs-5">{{ adminState.doctorForm.id ? 'Edit Doctor' : 'Add Doctor' }}</h2><button type="button" class="btn-close" @click="$emit('close-doctor-modal')"></button></div><div class="modal-body"><form class="row g-3" @submit.prevent="$emit('save-doctor')"><div class="col-md-6"><label class="form-label">Username</label><input v-model.trim="adminState.doctorForm.username" type="text" class="form-control" required></div><div class="col-md-6"><label class="form-label">Email</label><input v-model.trim="adminState.doctorForm.email" type="email" class="form-control" placeholder="Optional"></div><div class="col-md-6"><label class="form-label">Password</label><input v-model="adminState.doctorForm.password" type="password" class="form-control" :required="!adminState.doctorForm.id"></div><div class="col-md-6"><label class="form-label">Name</label><input v-model.trim="adminState.doctorForm.name" type="text" class="form-control" required></div><div class="col-md-6"><label class="form-label">Department</label><select v-model="adminState.doctorForm.department_id" class="form-select" required><option value="">Select department</option><option v-for="department in adminState.departments" :key="department.id" :value="String(department.id)">{{ department.name }}</option></select></div><div class="col-md-6"><label class="form-label">Specialization</label><input v-model.trim="adminState.doctorForm.specialization" type="text" class="form-control" required></div><div class="col-md-6"><label class="form-label">Experience</label><input v-model="adminState.doctorForm.experience_years" type="number" min="0" class="form-control" required></div><div class="col-12 d-flex justify-content-end gap-2"><button type="button" class="btn btn-outline-secondary" @click="$emit('close-doctor-modal')">Cancel</button><button type="submit" class="btn btn-primary" :disabled="loading">{{ loading ? 'Saving...' : 'Save Doctor' }}</button></div></form></div></div></div></div>
            <div v-if="adminState.selectedHistoryMeta" class="modal fade show d-block" tabindex="-1" style="background: rgba(0,0,0,0.5);"><div class="modal-dialog modal-dialog-centered modal-lg"><div class="modal-content"><div class="modal-header"><div><h2 class="modal-title fs-5">Patient History</h2><small class="text-muted">{{ adminState.selectedHistoryMeta.patient }} | {{ adminState.selectedHistoryMeta.department }}</small></div><button type="button" class="btn-close" @click="$emit('close-history')"></button></div><div class="modal-body"><div class="table-responsive"><table class="table"><thead class="table-light"><tr><th>Visit Type</th><th>Test Done</th><th>Diagnosis</th><th>Prescription</th><th>Medicines</th></tr></thead><tbody><tr v-if="!adminState.selectedHistoryRows.length"><td colspan="5" class="text-center text-muted">No history found.</td></tr><tr v-for="row in adminState.selectedHistoryRows" :key="'admin-history-' + row.id"><td>{{ row.visitType }}</td><td>{{ row.testDone }}</td><td>{{ row.diagnosis }}</td><td>{{ row.prescription }}</td><td>{{ row.medicines }}</td></tr></tbody></table></div></div></div></div></div>
            <div v-if="adminState.selectedAppointmentHistory" class="modal fade show d-block" tabindex="-1" style="background: rgba(0,0,0,0.5);"><div class="modal-dialog modal-dialog-centered modal-lg"><div class="modal-content"><div class="modal-header"><div><h2 class="modal-title fs-5">Appointment History</h2><small class="text-muted">{{ adminState.selectedAppointmentHistory.patient }} | {{ adminState.selectedAppointmentHistory.doctor }} | {{ adminState.selectedAppointmentHistory.when }}</small></div><button type="button" class="btn-close" @click="$emit('close-appointment-history')"></button></div><div class="modal-body"><div v-if="adminState.selectedAppointmentHistory.done"><div class="row g-3"><div class="col-md-6"><div class="fw-semibold">Diagnosis</div><div>{{ adminState.selectedAppointmentHistory.diagnosis }}</div></div><div class="col-md-6"><div class="fw-semibold">Prescription</div><div>{{ adminState.selectedAppointmentHistory.prescription }}</div></div><div class="col-md-6"><div class="fw-semibold">Visit Type</div><div>{{ adminState.selectedAppointmentHistory.visitType }}</div></div><div class="col-md-6"><div class="fw-semibold">Tests Done</div><div>{{ adminState.selectedAppointmentHistory.testDone }}</div></div><div class="col-md-6"><div class="fw-semibold">Medicines</div><div>{{ adminState.selectedAppointmentHistory.medicines }}</div></div><div class="col-md-6"><div class="fw-semibold">Clinical Notes</div><div>{{ adminState.selectedAppointmentHistory.notes }}</div></div></div></div><div v-else class="text-muted">Not done yet.</div></div></div></div></div>
            <div v-if="adminState.selectedBlacklistDoctor" class="modal fade show d-block" tabindex="-1" style="background: rgba(0,0,0,0.5);"><div class="modal-dialog modal-dialog-centered"><div class="modal-content"><div class="modal-header"><div><h2 class="modal-title fs-5">Blacklist Reason</h2><small class="text-muted">{{ adminState.selectedBlacklistDoctor.name }}</small></div><button type="button" class="btn-close" @click="$emit('close-blacklist-reason')"></button></div><div class="modal-body">{{ adminState.selectedBlacklistDoctor.reason }}</div></div></div></div>
        </div>
    `,
};
const DoctorView = {
    props: ["loading", "doctorState", "formatDateTime"],
    emits: ["logout", "update-status", "open-complete", "submit-complete", "add-slot", "remove-slot", "save-availability", "open-history", "close-history", "close-complete"],
    computed: {
        todayIso() { return toLocalIsoDate(new Date()); },
        weekEndIso() { const future = new Date(); future.setDate(future.getDate() + 6); return toLocalIsoDate(future); },
        pageSize() { return 5; },
        todayAppointmentsAll() {
            return sortAppointmentsByLatest(
                (this.doctorState.appointments || []).filter((appointment) => appointment.status === "Booked" && appointment.date === this.todayIso)
            );
        },
        weekAppointmentsAll() {
            return sortAppointmentsByLatest(
                (this.doctorState.appointments || []).filter((appointment) => appointment.status === "Booked" && appointment.date > this.todayIso && appointment.date <= this.weekEndIso)
            );
        },
        completedAppointmentsAll() {
            return sortAppointmentsByLatest(
                (this.doctorState.appointments || []).filter((appointment) => appointment.status === "Completed" || appointment.status === "Cancelled")
            );
        },
        assignedPatientsAll() {
            const seen = new Set();
            return sortAppointmentsByLatest(this.doctorState.appointments || [])
                .map((appointment) => appointment.patient)
                .filter((patient) => patient && !seen.has(patient.id) && seen.add(patient.id));
        },
        todayAppointments() { return this.paginateItems(this.todayAppointmentsAll, this.doctorState.pagination.today); },
        weekAppointments() { return this.paginateItems(this.weekAppointmentsAll, this.doctorState.pagination.week); },
        completedAppointments() { return this.paginateItems(this.completedAppointmentsAll, this.doctorState.pagination.completed); },
        assignedPatients() { return this.paginateItems(this.assignedPatientsAll, this.doctorState.pagination.assigned); },
        completionAppointment() { return (this.doctorState.appointments || []).find((appointment) => appointment.id === this.doctorState.completionAppointmentId) || null; },
    },
    methods: {
        paginateItems(items, page) {
            const currentPage = Math.max(1, page || 1);
            const start = (currentPage - 1) * this.pageSize;
            return items.slice(start, start + this.pageSize);
        },
        totalPages(items) {
            return Math.max(1, Math.ceil(items.length / this.pageSize));
        },
        pageSummary(items, page) {
            if (!items.length) return "0 of 0";
            const currentPage = Math.min(Math.max(1, page || 1), this.totalPages(items));
            const start = (currentPage - 1) * this.pageSize + 1;
            const end = Math.min(currentPage * this.pageSize, items.length);
            return `${start}-${end} of ${items.length}`;
        },
        previousPage(section, items) {
            if (!this.doctorState.pagination) return;
            const currentPage = this.doctorState.pagination[section] || 1;
            this.doctorState.pagination[section] = Math.max(1, Math.min(currentPage - 1, this.totalPages(items)));
        },
        nextPage(section, items) {
            if (!this.doctorState.pagination) return;
            const currentPage = this.doctorState.pagination[section] || 1;
            this.doctorState.pagination[section] = Math.max(1, Math.min(currentPage + 1, this.totalPages(items)));
        },
    },
    template: `
        <div class="d-grid gap-4">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-3">
                <div>
                    <h1 class="h3 mb-1">{{ doctorState.profile ? doctorState.profile.name + "'s Dashboard" : 'Doctor Dashboard' }}</h1>
                    <p class="text-muted mb-0">Manage appointments, treatments, and availability.</p>
                </div>
                <button type="button" class="btn btn-outline-secondary" @click="$emit('logout')">Logout</button>
            </div>
            <div class="row g-4">
                <div class="col-lg-8">
                    <div class="d-grid gap-4">
                        <div class="card shadow-sm">
                            <div class="card-header bg-white"><h2 class="h5 mb-0">Today's Appointments</h2></div>
                            <div class="table-responsive">
                                <table class="table mb-0">
                                    <thead class="table-light">
                                        <tr><th>Patient Name</th><th>Time</th><th>Actions</th></tr>
                                    </thead>
                                    <tbody>
                                        <tr v-if="!todayAppointments.length"><td colspan="3" class="text-center text-muted py-4">No appointments scheduled for today.</td></tr>
                                        <tr v-for="appointment in todayAppointments" :key="appointment.id">
                                            <td>{{ appointment.patient ? appointment.patient.name : '-' }}</td>
                                            <td>{{ formatDateTime(appointment.date, appointment.time) }}</td>
                                            <td class="d-flex gap-2 flex-wrap">
                                                <button v-if="appointment.patient" type="button" class="btn btn-outline-primary btn-sm" @click="$emit('open-history', appointment.patient.id)">View History</button>
                                                <button type="button" class="btn btn-outline-danger btn-sm" @click="$emit('update-status', { appointmentId: appointment.id, status: 'Cancelled' })">Cancel</button>
                                                <button type="button" class="btn btn-primary btn-sm" @click="$emit('open-complete', appointment.id)">Complete</button>
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                            <div class="card-footer bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
                                <small class="text-muted">Showing {{ pageSummary(todayAppointmentsAll, doctorState.pagination.today) }}</small>
                                <div class="d-flex gap-2">
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="doctorState.pagination.today <= 1" @click="previousPage('today', todayAppointmentsAll)">Previous</button>
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="doctorState.pagination.today >= totalPages(todayAppointmentsAll)" @click="nextPage('today', todayAppointmentsAll)">Next</button>
                                </div>
                            </div>
                        </div>
                        <div class="card shadow-sm">
                            <div class="card-header bg-white"><h2 class="h5 mb-0">Week Appointments</h2></div>
                            <div class="table-responsive">
                                <table class="table mb-0">
                                    <thead class="table-light">
                                        <tr><th>Patient Name</th><th>Date + Time</th><th>Actions</th></tr>
                                    </thead>
                                    <tbody>
                                        <tr v-if="!weekAppointments.length"><td colspan="3" class="text-center text-muted py-4">No appointments scheduled this week.</td></tr>
                                        <tr v-for="appointment in weekAppointments" :key="'week-' + appointment.id">
                                            <td>{{ appointment.patient ? appointment.patient.name : '-' }}</td>
                                            <td>{{ formatDateTime(appointment.date, appointment.time) }}</td>
                                            <td class="d-flex gap-2 flex-wrap">
                                                <button v-if="appointment.patient" type="button" class="btn btn-outline-primary btn-sm" @click="$emit('open-history', appointment.patient.id)">View History</button>
                                                <button type="button" class="btn btn-outline-danger btn-sm" @click="$emit('update-status', { appointmentId: appointment.id, status: 'Cancelled' })">Cancel</button>
                                                <button type="button" class="btn btn-primary btn-sm" @click="$emit('open-complete', appointment.id)">Complete</button>
                                            </td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                            <div class="card-footer bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
                                <small class="text-muted">Showing {{ pageSummary(weekAppointmentsAll, doctorState.pagination.week) }}</small>
                                <div class="d-flex gap-2">
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="doctorState.pagination.week <= 1" @click="previousPage('week', weekAppointmentsAll)">Previous</button>
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="doctorState.pagination.week >= totalPages(weekAppointmentsAll)" @click="nextPage('week', weekAppointmentsAll)">Next</button>
                                </div>
                            </div>
                        </div>
                        <div class="card shadow-sm">
                            <div class="card-header bg-white"><h2 class="h5 mb-0">Completed Appointments</h2></div>
                            <div class="table-responsive">
                                <table class="table mb-0">
                                    <thead class="table-light">
                                        <tr><th>Patient Name</th><th>Date + Time</th><th>Result</th><th>History</th></tr>
                                    </thead>
                                    <tbody>
                                        <tr v-if="!completedAppointments.length"><td colspan="4" class="text-center text-muted py-4">No completed appointments yet.</td></tr>
                                        <tr v-for="appointment in completedAppointments" :key="'completed-' + appointment.id">
                                            <td>{{ appointment.patient ? appointment.patient.name : '-' }}</td>
                                            <td>{{ formatDateTime(appointment.date, appointment.time) }}</td>
                                            <td>
                                                <span v-if="appointment.result === 'successful'" class="badge text-bg-success">Successful</span>
                                                <span v-else-if="appointment.status === 'Cancelled'" class="badge text-bg-secondary">Cancelled</span>
                                                <span v-else-if="appointment.result === 'unsuccessful'" class="badge text-bg-danger">Unsuccessful</span>
                                                <span v-else class="badge text-bg-light">Pending</span>
                                            </td>
                                            <td><button v-if="appointment.patient" type="button" class="btn btn-outline-primary btn-sm" @click="$emit('open-history', appointment.patient.id)">View History</button></td>
                                        </tr>
                                    </tbody>
                                </table>
                            </div>
                            <div class="card-footer bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
                                <small class="text-muted">Showing {{ pageSummary(completedAppointmentsAll, doctorState.pagination.completed) }}</small>
                                <div class="d-flex gap-2">
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="doctorState.pagination.completed <= 1" @click="previousPage('completed', completedAppointmentsAll)">Previous</button>
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="doctorState.pagination.completed >= totalPages(completedAppointmentsAll)" @click="nextPage('completed', completedAppointmentsAll)">Next</button>
                                </div>
                            </div>
                        </div>
                        <div class="card shadow-sm">
                            <div class="card-header bg-white"><h2 class="h5 mb-0">Patients Assigned</h2></div>
                            <ul class="list-group list-group-flush">
                                <li v-if="!assignedPatients.length" class="list-group-item text-muted">No patients assigned yet.</li>
                                <li v-for="patient in assignedPatients" :key="'assigned-' + patient.id" class="list-group-item d-flex justify-content-between align-items-center">
                                    <span class="fw-semibold">{{ patient.name }}</span>
                                    <button type="button" class="btn btn-outline-primary btn-sm" @click="$emit('open-history', patient.id)">View History</button>
                                </li>
                            </ul>
                            <div class="card-footer bg-white d-flex justify-content-between align-items-center flex-wrap gap-2">
                                <small class="text-muted">Showing {{ pageSummary(assignedPatientsAll, doctorState.pagination.assigned) }}</small>
                                <div class="d-flex gap-2">
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="doctorState.pagination.assigned <= 1" @click="previousPage('assigned', assignedPatientsAll)">Previous</button>
                                    <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="doctorState.pagination.assigned >= totalPages(assignedPatientsAll)" @click="nextPage('assigned', assignedPatientsAll)">Next</button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="col-lg-4">
                    <div class="card shadow-sm h-100">
                        <div class="card-header bg-white"><h2 class="h5 mb-0">Availability</h2></div>
                        <div class="card-body">
                            <div class="d-grid gap-3">
                                <div v-for="day in doctorState.availabilityDays" :key="day.date" class="border rounded p-3">
                                    <div class="fw-semibold mb-2">{{ day.label }}</div>
                                    <div v-if="!day.slots.length" class="text-muted small mb-2">No slots added.</div>
                                    <div v-for="slot in day.slots" :key="day.date + '-' + slot.start + '-' + slot.end" class="row g-2 align-items-center mb-2">
                                        <div class="col-5"><input type="time" v-model="slot.start" class="form-control"></div>
                                        <div class="col-5"><input type="time" v-model="slot.end" class="form-control"></div>
                                        <div class="col-2"><button type="button" class="btn btn-outline-danger btn-sm w-100" @click="$emit('remove-slot', { day, slot })">&times;</button></div>
                                    </div>
                                    <button type="button" class="btn btn-outline-primary btn-sm mt-2" @click="$emit('add-slot', day)">+ Add Slot</button>
                                </div>
                            </div>
                            <button type="button" class="btn btn-primary w-100 mt-3" :disabled="loading" @click="$emit('save-availability')">{{ loading ? 'Updating...' : 'Update Availability' }}</button>
                        </div>
                    </div>
                </div>
            </div>
            <div v-if="doctorState.showCompleteModal" class="modal fade show d-block" tabindex="-1" style="background: rgba(0,0,0,0.5);"><div class="modal-dialog modal-dialog-centered modal-lg"><div class="modal-content"><div class="modal-header"><div><h2 class="modal-title fs-5">Complete Appointment</h2><small class="text-muted" v-if="completionAppointment">{{ completionAppointment.patient ? completionAppointment.patient.name : '' }}</small></div><button type="button" class="btn-close" @click="$emit('close-complete')"></button></div><div class="modal-body"><div class="row g-3"><div class="col-md-6"><input v-model.trim="doctorState.historyForm.visitType" type="text" class="form-control" placeholder="Visit Type"></div><div class="col-md-6"><input v-model.trim="doctorState.historyForm.testDone" type="text" class="form-control" placeholder="Tests Done"></div><div class="col-12"><textarea v-model.trim="doctorState.historyForm.diagnosis" class="form-control" rows="3" placeholder="Diagnosis"></textarea></div><div class="col-12"><textarea v-model.trim="doctorState.historyForm.prescription" class="form-control" rows="3" placeholder="Prescription"></textarea></div><div class="col-12"><textarea v-model.trim="doctorState.historyForm.medicines" class="form-control" rows="3" placeholder="Medicines"></textarea></div><div class="col-12"><textarea v-model.trim="doctorState.historyForm.extraNotes" class="form-control" rows="3" placeholder="Notes"></textarea></div></div></div><div class="modal-footer"><button type="button" class="btn btn-outline-secondary" @click="$emit('close-complete')">Cancel</button><button type="button" class="btn btn-primary" @click="$emit('submit-complete')">Submit</button></div></div></div></div>
            <div v-if="doctorState.selectedHistoryMeta" class="modal fade show d-block" tabindex="-1" style="background: rgba(0,0,0,0.5);"><div class="modal-dialog modal-dialog-centered modal-lg"><div class="modal-content"><div class="modal-header"><div><h2 class="modal-title fs-5">{{ doctorState.selectedHistoryMeta.patient }}</h2><small class="text-muted">{{ doctorState.selectedHistoryMeta.department }}</small></div><button type="button" class="btn-close" @click="$emit('close-history')"></button></div><div class="modal-body"><div class="table-responsive"><table class="table"><thead class="table-light"><tr><th>Visit Type</th><th>Test Done</th><th>Diagnosis</th><th>Prescription</th><th>Medicines</th></tr></thead><tbody><tr v-if="!doctorState.selectedHistoryRows.length"><td colspan="5" class="text-center text-muted">No history found for this patient.</td></tr><tr v-for="row in doctorState.selectedHistoryRows" :key="'doctor-history-' + row.id"><td>{{ row.visitType }}</td><td>{{ row.testDone }}</td><td>{{ row.diagnosis }}</td><td>{{ row.prescription }}</td><td>{{ row.medicines }}</td></tr></tbody></table></div></div></div></div></div>
        </div>
    `,
};
const PatientView = {
    props: ["loading", "patientState", "formatDateTime", "formatDate", "formatTime"],
    emits: ["change-section", "open-department-details", "open-doctor-details", "open-availability", "close-patient-modal", "select-slot", "cancel-appointment", "save-profile", "go-history", "open-reschedule"],
    computed: {
        selectedDepartment() { return (this.patientState.departments || []).find((item) => item.id === this.patientState.selectedDepartmentId) || null; },
        filteredDoctors() { if (!this.patientState.selectedDepartmentId) return []; return (this.patientState.doctors || []).filter((doctor) => doctor.department_id === this.patientState.selectedDepartmentId); },
        selectedDoctor() { return (this.patientState.doctors || []).find((doctor) => doctor.id === this.patientState.selectedDoctorId) || null; },
        groupedAvailability() { return groupAvailabilitySlots(this.patientState.currentAvailability || []); },
    },
    template: `
        <div class="d-grid gap-4">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-3"><div><h1 class="h3 mb-1">{{ patientState.profile ? patientState.profile.name + "'s Dashboard" : 'Patient Dashboard' }}</h1><p class="text-muted mb-0">Book appointments by department, doctor, and live availability.</p></div><div class="d-flex gap-2 flex-wrap"><button type="button" class="btn btn-outline-primary" @click="$emit('change-section', 'editProfile')">Edit Profile</button><button type="button" class="btn btn-outline-primary" @click="$emit('go-history')">History</button><button type="button" class="btn btn-outline-secondary" @click="$emit('logout')">Logout</button></div></div>
            <template v-if="patientState.currentSection === 'dashboard'">
                <div class="card shadow-sm">
                    <div class="card-header bg-white"><h2 class="h5 mb-0">Departments</h2></div>
                    <div class="card-body">
                        <div class="row g-3">
                            <div v-if="!patientState.departments.length" class="col-12 text-muted">No departments available.</div>
                            <div v-for="department in patientState.departments" :key="department.id" class="col-md-6 col-xl-4">
                                <div class="card h-100 border">
                                    <div class="card-body d-flex flex-column">
                                        <h3 class="h6">{{ department.name }}</h3>
                                        <p class="text-muted small flex-grow-1 mb-3">{{ department.description || 'Department information is not available.' }}</p>
                                        <button type="button" class="btn btn-outline-primary btn-sm align-self-start" @click="$emit('open-department-details', department.id)">View</button>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
                <div class="card shadow-sm">
                    <div class="card-header bg-white"><h2 class="h5 mb-0">Upcoming Appointments</h2></div>
                    <div class="table-responsive">
                        <table class="table mb-0">
                            <thead class="table-light"><tr><th>Doctor</th><th>Department</th><th>Date + Time</th><th>Actions</th></tr></thead>
                            <tbody>
                                <tr v-if="!patientState.upcomingAppointments.length"><td colspan="4" class="text-center text-muted py-4">No upcoming appointments.</td></tr>
                                <tr v-for="appointment in patientState.upcomingAppointments" :key="appointment.id">
                                    <td>{{ appointment.doctor ? appointment.doctor.name : '-' }}</td>
                                    <td>{{ appointment.doctor && appointment.doctor.department ? appointment.doctor.department.name : '-' }}</td>
                                    <td>{{ formatDateTime(appointment.date, appointment.time) }}</td>
                                    <td class="d-flex gap-2 flex-wrap"><button type="button" class="btn btn-outline-primary btn-sm" @click="$emit('open-reschedule', appointment)">Reschedule</button><button type="button" class="btn btn-outline-danger btn-sm" @click="$emit('cancel-appointment', appointment.id)">Cancel</button></td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </template>
            <template v-else-if="patientState.currentSection === 'editProfile'"><div class="row justify-content-center"><div class="col-12 col-md-8 col-lg-5"><div class="card shadow-sm"><div class="card-body p-4"><h2 class="h4 text-center mb-4">Edit Profile</h2><form class="d-grid gap-3" @submit.prevent="$emit('save-profile')"><div><label class="form-label">Name</label><input v-model.trim="patientState.editProfileForm.name" type="text" class="form-control" required></div><div><label class="form-label">Age</label><input v-model="patientState.editProfileForm.age" type="number" min="0" class="form-control" required></div><div><label class="form-label">Contact</label><input v-model.trim="patientState.editProfileForm.contact" type="text" class="form-control" required></div><div><label class="form-label">Email</label><input v-model.trim="patientState.editProfileForm.email" type="email" class="form-control" required></div><div class="d-flex justify-content-end gap-2"><button type="button" class="btn btn-outline-secondary" @click="$emit('change-section', 'dashboard')">Cancel</button><button type="submit" class="btn btn-primary">Save</button></div></form></div></div></div></div></template>
            <template v-else-if="patientState.currentSection === 'departmentDetails'">
                <div class="card shadow-sm">
                    <div class="card-header bg-white d-flex justify-content-between align-items-center flex-wrap gap-2"><div><h2 class="h4 mb-1">{{ selectedDepartment ? selectedDepartment.name : 'Department Details' }}</h2><p class="text-muted mb-0">{{ selectedDepartment && selectedDepartment.description ? selectedDepartment.description : 'Department overview will appear here.' }}</p></div><button type="button" class="btn btn-outline-secondary" @click="$emit('change-section', 'dashboard')">Back</button></div>
                    <div class="card-body">
                        <div class="row g-3">
                            <div v-if="!filteredDoctors.length" class="col-12 text-muted">No doctors found for this department.</div>
                            <div v-for="doctor in filteredDoctors" :key="doctor.id" class="col-md-6">
                                <div class="card h-100 border">
                                    <div class="card-body d-flex flex-column">
                                        <h3 class="h6">{{ doctor.name }}</h3>
                                        <p class="text-muted small mb-2">{{ doctor.specialization || 'General practice' }}</p>
                                        <div class="d-flex gap-2 flex-wrap mt-auto"><button type="button" class="btn btn-outline-primary btn-sm" @click="$emit('open-doctor-details', doctor.id)">View Profile</button><button type="button" class="btn btn-primary btn-sm" @click="$emit('open-availability', doctor.id)">Check Availability</button></div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </template>
            <template v-else-if="patientState.currentSection === 'availability'">
                <div class="card shadow-sm">
                    <div class="card-header bg-white d-flex justify-content-between align-items-center flex-wrap gap-2"><div><h2 class="h4 mb-1">{{ selectedDoctor ? selectedDoctor.name : 'Doctor Availability' }}</h2><p class="text-muted mb-0">{{ selectedDoctor ? (selectedDoctor.specialization || 'General practice') : 'Choose a doctor to continue.' }}</p></div><button type="button" class="btn btn-outline-secondary" @click="$emit('change-section', 'departmentDetails')">Back</button></div>
                    <div class="card-body">
                        <div v-if="patientState.rescheduleTargetId" class="alert alert-info">Select a new slot to reschedule this appointment.</div>
                        <div v-if="!Object.keys(groupedAvailability).length" class="text-muted">No valid slots are available for the next 7 days.</div>
                        <div v-for="(slots, date) in groupedAvailability" :key="date" class="border rounded p-3 mb-3">
                            <div class="fw-semibold mb-2">{{ formatDate(date) }}</div>
                            <div class="d-flex gap-2 flex-wrap">
                                <button v-for="slot in slots" :key="slot.id || (slot.date + '-' + slot.start_time + '-' + slot.end_time)" type="button" class="btn btn-outline-primary btn-sm" :disabled="loading" @click="$emit('select-slot', slot)">{{ formatTime(slot.start_time) }} - {{ formatTime(slot.end_time) }}</button>
                            </div>
                        </div>
                    </div>
                </div>
            </template>
            <div v-if="patientState.showModal && patientState.modalType === 'doctorDetails'" class="modal fade show d-block" tabindex="-1" style="background: rgba(0,0,0,0.5);"><div class="modal-dialog modal-dialog-centered modal-lg"><div class="modal-content"><div class="modal-header"><h2 class="modal-title fs-5">{{ selectedDoctor ? selectedDoctor.name : 'Doctor Profile' }}</h2><button type="button" class="btn-close" @click="$emit('close-patient-modal')"></button></div><div class="modal-body"><div class="row g-3" v-if="selectedDoctor"><div class="col-md-4 fw-semibold">Specialization</div><div class="col-md-8">{{ selectedDoctor.specialization || 'General practice' }}</div><div class="col-md-4 fw-semibold">Experience</div><div class="col-md-8">{{ selectedDoctor.experience_years || 0 }} years</div><div class="col-md-4 fw-semibold">Department</div><div class="col-md-8">{{ selectedDoctor.department ? selectedDoctor.department.name : 'General' }}</div><div class="col-md-4 fw-semibold">Description</div><div class="col-md-8">{{ selectedDepartment && selectedDepartment.description ? selectedDepartment.description : 'Doctor profile description is not available.' }}</div></div></div></div></div></div>
        </div>
    `,
};

const BookingView = {
    emits: ["go-patient"],
    template: `
        <div class="row justify-content-center">
            <div class="col-12 col-md-8 col-lg-6">
                <div class="card shadow-sm">
                    <div class="card-body p-4 text-center">
                        <h2 class="h4 mb-3">Booking Has Moved</h2>
                        <p class="text-muted mb-4">Use the patient dashboard to follow the new flow: Department → Doctor → Availability → Book.</p>
                        <button type="button" class="btn btn-primary" @click="$emit('go-patient')">Go to Patient Dashboard</button>
                    </div>
                </div>
            </div>
        </div>
    `,
};

const HistoryView = {
    props: ["patientState", "formatDateTime"],
    emits: ["go-patient", "export-history", "download-history", "logout", "open-reschedule"],
    methods: {
        parseStructuredNotes,
        canRebook(record) {
            const appointmentAt = parseLocalDate(record.date, record.time);
            return !!(record && record.status === "Cancelled" && appointmentAt && appointmentAt.getTime() >= new Date().getTime());
        },
    },
    computed: {
        pastAppointments() {
            return (this.patientState.history || []).filter((record) => {
                const appointmentAt = parseLocalDate(record.date, record.time);
                return record.status !== "Booked" || (appointmentAt && appointmentAt.getTime() < new Date().getTime());
            });
        },
        message() {
            return this.patientState.exportMessage;
        },
    },
    template: `
        <div class="d-grid gap-4">
            <div class="d-flex justify-content-between align-items-center flex-wrap gap-3"><div><h1 class="h3 mb-1">Patient History</h1><p class="text-muted mb-0">{{ patientState.profile ? patientState.profile.name : 'Patient' }}</p></div><div class="d-flex gap-2 flex-wrap"><button type="button" class="btn btn-outline-secondary" @click="$emit('go-patient')">Back to Dashboard</button><button type="button" class="btn btn-primary" @click="$emit('export-history')">Export CSV</button><button type="button" class="btn btn-outline-primary" @click="$emit('download-history')">Download</button><button type="button" class="btn btn-outline-secondary" @click="$emit('logout')">Logout</button></div></div>
            <div v-if="message" class="alert alert-info mb-0">{{ message }}</div>
            <div class="card shadow-sm"><div class="table-responsive"><table class="table mb-0"><thead class="table-light"><tr><th>Date + Time</th><th>Doctor</th><th>Diagnosis</th><th>Prescription</th><th>Notes</th><th>Actions</th></tr></thead><tbody><tr v-if="!pastAppointments.length"><td colspan="6" class="text-center text-muted py-4">No past appointments found.</td></tr><tr v-for="record in pastAppointments" :key="'history-' + record.id"><td>{{ formatDateTime(record.date, record.time) }}</td><td>{{ record.doctor ? record.doctor.name : '-' }}</td><td>{{ record.treatment ? record.treatment.diagnosis : '-' }}</td><td>{{ record.treatment ? record.treatment.prescription : '-' }}</td><td>{{ record.treatment ? (parseStructuredNotes(record.treatment.notes).extraNotes || '-') : '-' }}</td><td><button v-if="canRebook(record)" type="button" class="btn btn-outline-primary btn-sm" @click="$emit('open-reschedule', record)">Rebook</button><span v-else class="text-muted">-</span></td></tr></tbody></table></div></div>
        </div>
    `,
};

const viewMap = { login: LoginView, register: RegisterView, admin: AdminView, doctor: DoctorView, patient: PatientView, booking: BookingView, history: HistoryView };
Vue.createApp({
    components: viewMap,
    data() {
        return {
            loading: false,
            alert: { type: "danger", message: "" },
            currentView: ROUTE_TO_VIEW[currentPath] || "login",
            token: getStoredToken(),
            user: getStoredUser(),
            loginForm: { username: "", password: "" },
            registerForm: { username: "", password: "", name: "", age: "", contact: "", email: "" },
            adminState: { departments: [], doctors: [], users: [], appointments: [], search: { query: "", results: {} }, doctorForm: emptyDoctorForm(), showDoctorModal: false, selectedHistoryRows: [], selectedHistoryMeta: null, selectedAppointmentHistory: null, selectedBlacklistDoctor: null, pagination: { doctors: 1, patients: 1, appointments: 1, searchDoctors: 1, searchPatients: 1, blacklistedDoctors: 1 } },
            doctorState: { profile: null, appointments: [], availabilityDays: buildDoctorAvailabilityDays(), showCompleteModal: false, completionAppointmentId: null, historyForm: emptyHistoryForm(), selectedHistoryRows: [], selectedHistoryMeta: null, pagination: { today: 1, week: 1, completed: 1, assigned: 1 } },
            patientState: { profile: null, departments: [], doctors: [], upcomingAppointments: [], history: [], notifications: [], exportMessage: "", selectedDepartmentId: null, selectedDoctorId: null, currentSection: "dashboard", showModal: false, modalType: "", currentAvailability: [], selectedSlot: { date: "", start_time: "", end_time: "" }, bookingForm: emptyBookingForm(), editProfileForm: { name: "", age: "", contact: "", email: "" }, rescheduleTargetId: null },
        };
    },
    computed: {
        viewComponent() { return viewMap[this.currentView] || LoginView; },
    },
    methods: {
        formatDateTime(dateStr, timeStr) { const date = parseLocalDate(dateStr, timeStr); return date ? `${date.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" })} - ${date.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true })}` : "-"; },
        formatDate(dateStr) { const date = parseLocalDate(dateStr, "00:00"); return date ? date.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" }) : "-"; },
        formatTime(timeStr) { const time = parseLocalTime(timeStr); return time ? time.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }) : "-"; },
        setAlert(type, message) { this.alert.type = type; this.alert.message = message; },
        clearAlert() { this.alert.message = ""; },
        async runAction(action, successMessage = "") { this.loading = true; this.clearAlert(); try { const result = await action(); if (successMessage) this.setAlert("success", successMessage); return result; } catch (error) { this.setAlert("danger", extractError(error)); return null; } finally { this.loading = false; } },
        api(method, path, options = {}) { return apiRequest(this.token, method, path, options); },
        resetForms() { this.loginForm = { username: "", password: "" }; this.registerForm = { username: "", password: "", name: "", age: "", contact: "", email: "" }; },
        async handleLogin(form) { const response = await this.runAction(() => apiRequest("", "post", "/auth/login", { auth: false, data: form })); if (!response) return; const payload = response.data.data; saveSession(payload); this.token = payload.access_token; this.user = payload.user; this.resetForms(); await this.navigateForRole(payload.user.role); },
        async handleRegister(form) { const response = await this.runAction(() => apiRequest("", "post", "/auth/patient/register", { auth: false, data: form })); if (!response) return; const payload = response.data.data; saveSession(payload); this.token = payload.access_token; this.user = payload.user; this.resetForms(); await this.navigateForRole("patient"); },
        async navigateForRole(role) { if (role === "admin") { await this.loadAdminData(); this.currentView = "admin"; return; } if (role === "doctor") { await this.loadDoctorData(); this.currentView = "doctor"; return; } await this.loadPatientData(); this.currentView = (this.currentView === "booking" || this.currentView === "history") ? this.currentView : "patient"; },
        async changeView(view) { if (view === "register") { this.currentView = "register"; return; } if (!this.user) { this.currentView = "login"; return; } if (view === "admin" && this.user.role === "admin") { await this.loadAdminData(); this.currentView = "admin"; return; } if (view === "doctor" && this.user.role === "doctor") { await this.loadDoctorData(); this.currentView = "doctor"; return; } if (this.user.role === "patient") { await this.loadPatientData(); this.currentView = view; } },
        logout() { clearSession(); this.token = ""; this.user = null; this.currentView = "login"; },
        async loadAdminData() { await this.runAction(async () => { const [departments, doctors, users, appointments] = await Promise.all([this.api("get", "/admin/departments"), this.api("get", "/admin/doctors"), this.api("get", "/admin/users"), this.api("get", "/admin/appointments")]); this.adminState.departments = departments.data.data || []; this.adminState.doctors = doctors.data.data || []; this.adminState.users = users.data.data || []; this.adminState.appointments = appointments.data.data || []; this.adminState.selectedHistoryRows = []; this.adminState.selectedHistoryMeta = null; this.adminState.selectedAppointmentHistory = null; this.adminState.selectedBlacklistDoctor = null; this.adminState.pagination = { doctors: 1, patients: 1, appointments: 1, searchDoctors: 1, searchPatients: 1, blacklistedDoctors: 1 }; return true; }); },
        openCreateDoctor() { this.adminState.doctorForm = emptyDoctorForm(); this.adminState.showDoctorModal = true; },
        editDoctor(doctor) { this.adminState.doctorForm = { id: doctor.id, username: doctor.username, email: doctor.email || "", password: "", name: doctor.name, department_id: String(doctor.department_id), specialization: doctor.specialization, experience_years: String(doctor.experience_years) }; this.adminState.showDoctorModal = true; },
        closeDoctorModal() { this.adminState.showDoctorModal = false; this.adminState.doctorForm = emptyDoctorForm(); },
        async saveDoctor() { const path = this.adminState.doctorForm.id ? `/admin/doctors/${this.adminState.doctorForm.id}` : "/admin/doctors"; const method = this.adminState.doctorForm.id ? "put" : "post"; const response = await this.runAction(() => this.api(method, path, { data: this.adminState.doctorForm })); if (!response) return; this.closeDoctorModal(); await this.loadAdminData(); this.setAlert("success", response.data.message); },
        async deleteDoctor(doctorId) { if (!window.confirm("Delete this doctor?")) return; const response = await this.runAction(() => this.api("delete", `/admin/doctors/${doctorId}`)); if (!response) return; await this.loadAdminData(); this.setAlert("success", response.data.message); },
        async toggleBlacklist(userId) { const user = (this.adminState.users || []).find((item) => item.id === userId); if (!user) return; const active = !user.is_blacklisted; const actionLabel = active ? "blacklist" : "remove this blacklist from"; if (!window.confirm(`Are you sure you want to ${actionLabel} ${user.username}?`)) return; const reason = active ? window.prompt("Enter blacklist reason") || "" : ""; if (active && !reason.trim()) { this.setAlert("danger", "Blacklist reason is required."); return; } const response = await this.runAction(() => this.api("post", `/admin/users/${userId}/blacklist`, { data: { active, reason } })); if (!response) return; await this.loadAdminData(); this.setAlert("success", response.data.message); },
        async deactivatePatient(patientId) { if (!patientId || !window.confirm("Deactivate this patient account?")) return; const response = await this.runAction(() => this.api("patch", `/admin/patients/${patientId}/deactivate`)); if (!response) return; await this.loadAdminData(); this.setAlert("success", response.data.message); },
        async runAdminSearch() { if (!this.adminState.search.query) { this.adminState.search.results = {}; this.adminState.pagination.searchDoctors = 1; this.adminState.pagination.searchPatients = 1; return; } const response = await this.runAction(() => this.api("get", "/admin/search", { params: { query: this.adminState.search.query, target: "all" } })); if (!response) return; this.adminState.search.results = response.data.data || {}; this.adminState.pagination.searchDoctors = 1; this.adminState.pagination.searchPatients = 1; },
        openAdminHistory(appointment) { this.adminState.selectedHistoryRows = enrichHistoryRows((this.adminState.appointments || []).filter((item) => item.patient && appointment.patient && item.patient.id === appointment.patient.id)); this.adminState.selectedHistoryMeta = { patient: appointment.patient ? appointment.patient.name : "Patient History", department: appointment.doctor && appointment.doctor.department ? appointment.doctor.department.name : "-" }; },
        closeAdminHistory() { this.adminState.selectedHistoryMeta = null; this.adminState.selectedHistoryRows = []; },
        openAdminAppointmentHistory(appointment) { const details = parseStructuredNotes(appointment?.treatment?.notes || ''); const done = canViewAppointmentHistory(appointment) && appointment.treatment; this.adminState.selectedAppointmentHistory = { patient: appointment.patient ? appointment.patient.name : 'Patient', doctor: appointment.doctor ? appointment.doctor.name : 'Doctor', when: this.formatDateTime(appointment.date, appointment.time), done: !!done, diagnosis: done ? (appointment.treatment.diagnosis || '-') : '-', prescription: done ? (appointment.treatment.prescription || '-') : '-', visitType: done ? (details.visitType || '-') : '-', testDone: done ? (details.testDone || '-') : '-', medicines: done ? (details.medicines || '-') : '-', notes: done ? (details.extraNotes || '-') : '-' }; },
        closeAdminAppointmentHistory() { this.adminState.selectedAppointmentHistory = null; },
        openBlacklistReason(user) { this.adminState.selectedBlacklistDoctor = { name: user.profile ? user.profile.name : user.username, reason: user.blacklist_reason || 'No reason recorded.' }; },
        closeBlacklistReason() { this.adminState.selectedBlacklistDoctor = null; },
        async loadDoctorData() { const response = await this.runAction(() => this.api("get", "/doctor/dashboard")); if (!response) return; const dashboard = response.data.data; this.doctorState.profile = dashboard.profile; this.doctorState.appointments = dashboard.appointments || []; this.doctorState.availabilityDays = buildDoctorAvailabilityDays(dashboard.availability || []); this.doctorState.pagination = { today: 1, week: 1, completed: 1, assigned: 1 }; },
        openDoctorComplete(appointmentId) { const appointment = (this.doctorState.appointments || []).find((item) => item.id === appointmentId); const noteData = parseStructuredNotes(appointment?.treatment?.notes || ""); this.doctorState.completionAppointmentId = appointmentId; this.doctorState.historyForm = { visitType: noteData.visitType, testDone: noteData.testDone, diagnosis: appointment?.treatment?.diagnosis || "", prescription: appointment?.treatment?.prescription || "", medicines: noteData.medicines, extraNotes: noteData.extraNotes }; this.doctorState.showCompleteModal = true; },
        closeDoctorComplete() { this.doctorState.showCompleteModal = false; this.doctorState.completionAppointmentId = null; this.doctorState.historyForm = emptyHistoryForm(); },
        async submitDoctorCompletion() { if (!this.doctorState.completionAppointmentId) { this.setAlert("danger", "Select an appointment first."); return; } const payload = { diagnosis: this.doctorState.historyForm.diagnosis, prescription: this.doctorState.historyForm.prescription, notes: buildStructuredNotes(this.doctorState.historyForm) }; const response = await this.runAction(() => this.api("post", `/doctor/appointments/${this.doctorState.completionAppointmentId}/treatment`, { data: payload })); if (!response) return; this.closeDoctorComplete(); await this.loadDoctorData(); this.setAlert("success", "Treatment saved and appointment marked successful."); },
        async updateDoctorAppointmentStatus(payload) { if (payload.status === "Cancelled" && !window.confirm("Are you sure you want to cancel this appointment?")) return; const response = await this.runAction(() => this.api("patch", `/doctor/appointments/${payload.appointmentId}/status`, { data: { status: payload.status } })); if (!response) return; await this.loadDoctorData(); this.setAlert("success", response.data.message); },
        async openDoctorHistory(patientId) { const response = await this.runAction(() => this.api("get", `/doctor/patients/${patientId}/history`)); if (!response) return; const history = (response.data.data || []).filter((item) => item.treatment); this.doctorState.selectedHistoryRows = enrichHistoryRows(history); const patient = history.find((item) => item.patient)?.patient || (this.doctorState.appointments || []).map((appointment) => appointment.patient).find((item) => item && item.id === patientId); this.doctorState.selectedHistoryMeta = { patient: patient ? patient.name : "Patient History", department: this.doctorState.profile && this.doctorState.profile.department ? this.doctorState.profile.department.name : "-" }; },
        closeDoctorHistory() { this.doctorState.selectedHistoryMeta = null; this.doctorState.selectedHistoryRows = []; },
        addDoctorAvailabilitySlot(day) { day.slots.push(createAvailabilitySlot()); },
        removeDoctorAvailabilitySlot(payload) { payload.day.slots = payload.day.slots.filter((item) => item !== payload.slot); },
        async saveDoctorAvailability() { const slots = []; for (const day of this.doctorState.availabilityDays) { for (const slot of day.slots) { if (!slot.start || !slot.end) { this.setAlert("danger", `Please complete all availability times for ${day.label}.`); return; } if (slot.start >= slot.end) { this.setAlert("danger", `Availability end time must be later than start time for ${day.label}.`); return; } const selectedDate = slot.date || day.date; const selectedTime = slot.start; const slotDateTime = parseLocalDate(selectedDate, selectedTime); const now = new Date(); if (slotDateTime && slotDateTime.getTime() < now.getTime()) { continue; } slots.push({ date: selectedDate, start_time: selectedTime, end_time: slot.end, is_available: true }); } } const response = await this.runAction(() => this.api("put", "/doctor/availability", { data: { slots } })); if (!response) return; await this.loadDoctorData(); this.setAlert("success", response.data.message); },

        async loadPatientData() { await this.runAction(async () => { const [dashboard, departments, doctors, history] = await Promise.all([this.api("get", "/patient/dashboard"), this.api("get", "/patient/departments"), this.api("get", "/patient/doctors"), this.api("get", "/patient/appointments/history")]); this.patientState.profile = dashboard.data.data.profile; this.patientState.upcomingAppointments = dashboard.data.data.upcoming_appointments || []; this.patientState.notifications = dashboard.data.data.notifications || []; this.patientState.departments = departments.data.data || []; this.patientState.doctors = doctors.data.data || []; this.patientState.history = history.data.data || []; if (!this.patientState.selectedDepartmentId && this.patientState.departments.length) this.patientState.selectedDepartmentId = this.patientState.departments[0].id; if (!this.patientState.selectedDoctorId && this.patientState.doctors.length) this.patientState.selectedDoctorId = this.patientState.doctors[0].id; this.patientState.editProfileForm = { name: this.patientState.profile ? this.patientState.profile.name || "" : "", age: this.patientState.profile ? this.patientState.profile.age || "" : "", contact: this.patientState.profile ? this.patientState.profile.contact || "" : "", email: this.patientState.profile ? this.patientState.profile.email || "" : "" }; return true; }); },
        setPatientSection(section) { this.patientState.currentSection = section; this.currentView = "patient"; },
        selectPatientDepartment(departmentId) { this.patientState.selectedDepartmentId = departmentId; const matchingDoctor = (this.patientState.doctors || []).find((doctor) => doctor.department_id === departmentId); this.patientState.selectedDoctorId = matchingDoctor ? matchingDoctor.id : null; },
        openDepartmentDetails(departmentId) { this.selectPatientDepartment(departmentId); this.patientState.currentSection = "departmentDetails"; this.currentView = "patient"; },
        selectPatientDoctor(doctorId) { this.patientState.selectedDoctorId = doctorId; this.patientState.bookingForm.doctor_id = doctorId; },
        openPatientDoctorDetails(doctorId) { this.selectPatientDoctor(doctorId); this.patientState.modalType = "doctorDetails"; this.patientState.showModal = true; },
        async openPatientAvailability(doctorId) { this.selectPatientDoctor(doctorId); this.patientState.currentAvailability = []; this.patientState.selectedSlot = { date: "", start_time: "", end_time: "" }; const response = await this.runAction(() => this.api("get", `/patient/doctors/${doctorId}/availability`)); if (!response) return; this.patientState.currentAvailability = response.data.data.availability || []; this.patientState.currentSection = "availability"; this.currentView = "patient"; },
        closePatientModal() { this.patientState.showModal = false; this.patientState.modalType = ""; this.patientState.currentAvailability = []; this.patientState.selectedSlot = { date: "", start_time: "", end_time: "" }; },
        async selectPatientAvailabilitySlot(slot) { this.patientState.selectedSlot = { date: slot.date, start_time: slot.start_time, end_time: slot.end_time }; this.patientState.bookingForm.date = slot.date; this.patientState.bookingForm.time = slot.start_time; if (this.patientState.rescheduleTargetId) { const appointmentDateTime = buildAppointmentDateTime(slot.date, slot.start_time); const now = new Date(); if (appointmentDateTime && appointmentDateTime.getTime() < now.getTime()) { this.setAlert("danger", "Cannot book appointment in the past."); return; } if (!window.confirm(`Are you sure you want to reschedule this appointment to ${this.formatDateTime(slot.date, slot.start_time)}?`)) return; const response = await this.runAction(() => this.api("put", `/patient/appointments/${this.patientState.rescheduleTargetId}/reschedule`, { data: { date: slot.date, time: slot.start_time } })); if (!response) return; this.patientState.rescheduleTargetId = null; await this.loadPatientData(); this.patientState.currentSection = "dashboard"; this.currentView = "patient"; this.setAlert("success", response.data.message); return; } const response = await this.bookPatientAppointment({ doctor_id: this.patientState.selectedDoctorId, date: slot.date, time: slot.start_time }); if (!response) return; await this.loadPatientData(); this.patientState.currentSection = "dashboard"; this.currentView = "patient"; this.setAlert("success", response.data.message); },
        async bookPatientAppointment(form) { if (!form.doctor_id) { this.setAlert("danger", "Select a doctor first."); return null; } const appointmentDateTime = buildAppointmentDateTime(form.date, form.time); const now = new Date(); if (appointmentDateTime && appointmentDateTime.getTime() < now.getTime()) { this.setAlert("danger", "Cannot book appointment in the past."); return null; } return this.runAction(() => this.api("post", "/patient/appointments", { data: { doctor_id: Number(form.doctor_id), date: form.date, time: form.time } })); },
        async cancelPatientAppointment(appointmentId) { if (!window.confirm("Are you sure you want to cancel this appointment?")) return; const response = await this.runAction(() => this.api("patch", `/patient/appointments/${appointmentId}/cancel`)); if (!response) return; await this.loadPatientData(); this.setAlert("success", response.data.message); },
        async savePatientProfile() { const response = await this.runAction(() => this.api("patch", "/patient/profile", { data: this.patientState.editProfileForm })); if (!response) return; this.patientState.profile = response.data.data; this.patientState.editProfileForm = { name: this.patientState.profile.name || "", age: this.patientState.profile.age || "", contact: this.patientState.profile.contact || "", email: this.patientState.profile.email || "" }; if (this.user && this.user.role === "patient") { this.user = { ...this.user, email: this.patientState.profile.email, profile: this.patientState.profile }; saveStoredUser(this.user); } this.patientState.currentSection = "dashboard"; this.setAlert("success", response.data.message); },
        async openReschedule(appointment) { if (!window.confirm("Are you sure you want to reschedule this appointment?")) return; this.patientState.rescheduleTargetId = appointment.id; this.patientState.bookingForm = { doctor_id: appointment.doctor ? appointment.doctor.id : "", date: appointment.date, time: appointment.time }; this.patientState.selectedDoctorId = appointment.doctor ? appointment.doctor.id : null; this.patientState.selectedDepartmentId = appointment.doctor ? appointment.doctor.department_id : null; await this.openPatientAvailability(this.patientState.selectedDoctorId); this.setAlert("success", "Choose a new slot to reschedule your appointment."); },
        async exportHistory() { const response = await this.runAction(() => this.api("post", "/patient/exports/history")); if (!response) { this.patientState.exportMessage = "Error generating CSV."; return; } this.patientState.exportMessage = "CSV is being generated. Please check your email shortly."; },
        async downloadHistory() { const response = await this.runAction(() => this.api("post", "/patient/exports/history/download")); if (!response) { this.patientState.exportMessage = "Error generating CSV."; return; } const taskId = response.data.data ? response.data.data.task_id : ""; const queuedAt = response.data.data ? response.data.data.queued_at : ""; this.patientState.exportMessage = "CSV is being generated for download. It should begin within a few seconds."; const filename = await this.waitForHistoryExport(taskId, queuedAt); if (!filename) { this.patientState.exportMessage = "CSV is taking a little longer than expected. Please try Download again in a few seconds."; return; } await this.downloadHistoryFile(filename); },
        async waitForHistoryExport(taskId, queuedAt) { if (!taskId) return ""; for (let attempt = 0; attempt < 20; attempt += 1) { try { const response = await this.api("get", `/patient/exports/history/status/${taskId}`, { params: queuedAt ? { queued_at: queuedAt } : {} }); const status = response.data.data || {}; if (status.ready && status.filename) return status.filename; if (status.state === "FAILURE" && !status.filename) return ""; } catch (_error) {} await new Promise((resolve) => window.setTimeout(resolve, 250)); } return ""; },
        async downloadHistoryFile(filename) { const token = getStoredToken(); if (!token) { this.setAlert("danger", "Download failed."); return; } try { const response = await fetch(`${API_BASE}/api/patient/exports/history/download/${encodeURIComponent(filename)}`, { method: "GET", headers: { Authorization: `Bearer ${token}` } }); if (!response.ok) throw new Error("Download failed"); const blob = await response.blob(); const objectUrl = window.URL.createObjectURL(blob); const link = document.createElement("a"); link.href = objectUrl; link.download = filename; document.body.appendChild(link); link.click(); link.remove(); window.URL.revokeObjectURL(objectUrl); this.patientState.exportMessage = "CSV downloaded successfully."; } catch (_error) { this.patientState.exportMessage = "CSV is ready by email, but direct download failed."; this.setAlert("danger", "Download failed."); } },
        async loadInitialView() { if (!this.user || !this.token) { this.currentView = currentPath === "/register" ? "register" : "login"; return; } if (this.user.role === "admin") { await this.loadAdminData(); this.currentView = "admin"; return; } if (this.user.role === "doctor") { await this.loadDoctorData(); this.currentView = "doctor"; return; } await this.loadPatientData(); this.currentView = (currentPath === "/booking" || currentPath === "/history") ? ROUTE_TO_VIEW[currentPath] : "patient"; },
    },
    template: `
        <div class="container py-4"><div v-if="alert.message" class="alert alert-dismissible fade show" :class="alert.type === 'success' ? 'alert-success' : 'alert-danger'">{{ alert.message }}<button type="button" class="btn-close" @click="clearAlert"></button></div><component :is="viewComponent" :loading="loading" :form="currentView === 'login' ? loginForm : registerForm" :admin-state="adminState" :doctor-state="doctorState" :patient-state="patientState" :format-date-time="formatDateTime" :format-date="formatDate" :format-time="formatTime" @submit-login="handleLogin" @show-register="changeView('register')" @submit-register="handleRegister" @show-login="changeView('login')" @logout="logout" @run-search="runAdminSearch" @open-create-doctor="openCreateDoctor" @save-doctor="saveDoctor" @close-doctor-modal="closeDoctorModal" @edit-doctor="editDoctor" @toggle-blacklist="toggleBlacklist" @deactivate-patient="deactivatePatient" @open-history="currentView === 'admin' ? openAdminHistory($event) : openDoctorHistory($event)" @close-history="currentView === 'admin' ? closeAdminHistory() : closeDoctorHistory()" @open-appointment-history="openAdminAppointmentHistory" @close-appointment-history="closeAdminAppointmentHistory" @open-blacklist-reason="openBlacklistReason" @close-blacklist-reason="closeBlacklistReason" @update-status="updateDoctorAppointmentStatus" @open-complete="openDoctorComplete" @submit-complete="submitDoctorCompletion" @close-complete="closeDoctorComplete" @add-slot="addDoctorAvailabilitySlot" @remove-slot="removeDoctorAvailabilitySlot" @save-availability="saveDoctorAvailability" @change-section="setPatientSection" @open-department-details="openDepartmentDetails" @open-doctor-details="openPatientDoctorDetails" @open-availability="openPatientAvailability" @close-patient-modal="closePatientModal" @select-slot="selectPatientAvailabilitySlot" @cancel-appointment="cancelPatientAppointment" @save-profile="savePatientProfile" @go-history="changeView('history')" @open-reschedule="openReschedule" @go-patient="setPatientSection('dashboard')" @export-history="exportHistory" @download-history="downloadHistory"></component></div>
    `,
    async mounted() { await this.loadInitialView(); },
}).mount("#app");









