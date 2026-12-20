import { api } from '@/contexts/AuthContext';

// Auth Service
export const authService = {
  login: (email: string, password: string) =>
    api.post('/auth/login', { email, password }),

  register: (data: any) =>
    api.post('/auth/register', data),

  verifyEmail: (code: string) =>
    api.post('/auth/verify-email', { code }),

  resendVerification: () =>
    api.post('/auth/resend-verification'),

  forgotPassword: (email: string) =>
    api.post('/auth/forgot-password', { email }),

  resetPassword: (token: string, newPassword: string) =>
    api.post('/auth/reset-password', { token, newPassword }),

  getMe: () =>
    api.get('/auth/me'),

  logout: () =>
    api.post('/auth/logout'),

  updateProfile: (data: any) =>
    api.put('/auth/profile', data),

  refreshToken: () =>
    api.post('/auth/refresh-token'),
};

// Wallet Service
export const walletService = {
  getWallet: () =>
    api.get('/wallet'),

  getFundingOptions: () =>
    api.get('/wallet/funding-options'),

  getQuote: (data: { amount: number; country: string; currency: string; channel?: string }) =>
    api.post('/wallet/quote', data),

  initiateFunding: (data: { amount: number; country: string; currency: string; channel?: string; idempotencyKey?: string }) =>
    api.post('/wallet/fund/initiate', data),

  getFundingStatus: (reference: string) =>
    api.get(`/wallet/fund/${reference}`),

  getWithdrawOptions: () =>
    api.get('/wallet/withdraw/options'),

  getWithdrawQuote: (data: { amount: number; country: string; currency: string; channel?: string; exactOutput?: boolean }) =>
    api.post('/wallet/withdraw/quote', data),

  getInstitutions: (country: string) =>
    api.get('/wallet/institutions', { params: { country } }),

  getBeneficiaryRequirements: (params: { country: string; currency: string; channel?: string; type?: string }) =>
    api.get('/wallet/beneficiary-requirements', { params }),

  resolveAccount: (data: { country: string; accountNumber: string; bankCode: string }) =>
    api.post('/wallet/resolve-account', data),

  initiateWithdrawal: (data: {
    amount: number;
    country: string;
    currency: string;
    channel?: string;
    beneficiary: any;
    idempotencyKey?: string;
    narration?: string;
    reason?: string;
  }) =>
    api.post('/wallet/withdraw/initiate', data),

  getWithdrawalStatus: (reference: string) =>
    api.get(`/wallet/withdraw/${reference}`),

  getTransactions: (params?: { page?: number; limit?: number; type?: string }) =>
    api.get('/wallet/transactions', { params }),

  getTransactionDetails: (id: string) =>
    api.get(`/wallet/transactions/${id}`),

  getSolanaDepositInstructions: () =>
    api.get('/wallet/solana/deposit-instructions'),

  verifySolanaDeposit: (signature: string, mockData?: any) =>
    api.post('/wallet/solana/verify-deposit', { signature, mockData }),

  getSolanaDeposits: (params?: { page?: number; limit?: number }) =>
    api.get('/wallet/solana/deposits', { params }),

  getCapabilities: () =>
    api.get('/wallet/capabilities'),

  getCountries: () =>
    api.get('/wallet/countries'),

  withdrawSolana: (data: { amount: number; solanaAddress: string; idempotencyKey?: string }) =>
    api.post('/wallet/withdraw/solana', data),

  getSolanaWithdrawalStatus: (reference: string) =>
    api.get(`/wallet/withdraw/solana/${encodeURIComponent(reference)}`),

  getSwitchWallet: () =>
    api.get('/wallet/switch'),

  getRescueSupportedChains: () =>
    api.get('/wallet/rescue/supported-chains'),

  rescueToken: (data: { blockchain: string; tokenAddress: string; recipient: string }) =>
    api.post('/wallet/rescue', data),

  getRescueHistory: (params?: { page?: number; limit?: number }) =>
    api.get('/wallet/rescue/history', { params }),
};

// Upload Service
export const uploadService = {
  uploadImage: (file: File, onProgress?: (progress: number) => void) => {
    const formData = new FormData();
    formData.append('image', file);

    return api.post('/upload/image', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const progress = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(progress);
        }
      },
    });
  },

  /** Post video: can take a while (upload + conversion on the server), so it gets a long timeout. */
  uploadVideo: (file: File, onProgress?: (progress: number) => void) => {
    const formData = new FormData();
    formData.append('video', file);
    return api.post('/upload/video', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 10 * 60 * 1000,
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded * 100) / e.total));
      },
    });
  },

  uploadMultiple: (files: File[], onProgress?: (progress: number) => void) => {
    const formData = new FormData();
    files.forEach((file) => formData.append('images', file));

    return api.post('/upload/multiple', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const progress = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(progress);
        }
      },
    });
  },
};

// User Service
export const userService = {
  getProfile: () =>
    api.get('/users/profile'),

  updateProfile: (data: any) =>
    api.put('/users/profile', data),

  changePassword: (oldPassword: string, newPassword: string) =>
    api.put('/users/change-password', { oldPassword, newPassword }),

  getNotifications: (params?: { page?: number; limit?: number }) =>
    api.get('/users/notifications', { params }),

  markNotificationAsRead: (id: string) =>
    api.put(`/users/notifications/${id}/read`),

  markAllNotificationsAsRead: () =>
    api.put('/users/notifications/read-all'),
};

// Creator Service
export const creatorService = {
  getCreators: (params?: { page?: number; limit?: number; category?: string; search?: string }) =>
    api.get('/creators', { params }),

  getCreator: (id: string) =>
    api.get(`/creators/${id}`),

  getCreatorPortfolio: (id: string) =>
    api.get(`/creators/${id}/portfolio`),

  getCreatorReviews: (id: string, params?: { page?: number; limit?: number }) =>
    api.get(`/creators/${id}/reviews`, { params }),
};

// Booking Service
export const bookingService = {
  getBookings: (params?: { page?: number; limit?: number; status?: string }) =>
    api.get('/bookings', { params }),

  getBooking: (id: string) =>
    api.get(`/bookings/${id}`),

  createBooking: (data: any) =>
    api.post('/bookings', data),

  updateBookingStatus: (id: string, status: string) =>
    api.put(`/bookings/${id}/status`, { status }),

  cancelBooking: (id: string, reason?: string) =>
    api.post(`/bookings/${id}/cancel`, { reason }),
};

// Message Service
export const messageService = {
  getConversations: () =>
    api.get('/messages/conversations'),

  getMessages: (conversationId: string, params?: { page?: number; limit?: number }) =>
    api.get(`/messages/conversations/${conversationId}/messages`, { params }),

  sendMessage: (conversationId: string, content: string) =>
    api.post(`/messages/conversations/${conversationId}/messages`, { content }),

  createConversation: (participantId: string) =>
    api.post('/messages/conversations', { participantId }),

  markAsRead: (conversationId: string) =>
    api.put(`/messages/conversations/${conversationId}/read`),
};

// Categories Service
export const categoryService = {
  getCategories: () =>
    api.get('/categories'),

  getCategory: (id: string) =>
    api.get(`/categories/${id}`),
};

// Social Feed & Services API
function deviceViewerId(): string | undefined {
  try {
    const KEY = 'mal_viewer_id';
    let id = localStorage.getItem(KEY);
    if (!id || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return undefined;
  }
}

export const socialService = {
  getFeed: (params?: { tab?: string; category?: string; page?: number; limit?: number; since?: string; creatorId?: string; serviceId?: string }) =>
    api.get('/services/feed', { params }),

  checkNewPosts: (since: string) =>
    api.get('/services/feed', { params: { since } }),

  // Sent with a random id kept on this device, so a signed-out person's view counts once.
  recordImpression: (serviceId: string) =>
    api.post(`/services/${serviceId}/impression`, { viewerId: deviceViewerId() }),

  toggleLike: (serviceId: string) =>
    api.post(`/services/${serviceId}/like`),

  getComments: (serviceId: string, sort?: 'latest' | 'popular') =>
    api.get(`/services/${serviceId}/comments`, { params: { sort } }),

  addComment: (serviceId: string, text: string, parentId?: string) =>
    api.post(`/services/${serviceId}/comments`, parentId ? { text, parentId } : { text }),

  toggleCommentLike: (serviceId: string, commentId: string) =>
    api.post(`/services/${serviceId}/comments/${commentId}/like`),

  getPost: (serviceId: string) =>
    api.get(`/services/${serviceId}`),

  createPost: (data: { title?: string; description: string; images?: string[]; directLink?: string }) =>
    api.post('/services', data),

  deletePost: (serviceId: string) =>
    api.delete(`/services/${serviceId}`),
};

// Opportunities & Projects Service
export const projectService = {
  getProjects: (params?: { category?: string; minBudget?: number; maxBudget?: number; timeline?: string; search?: string }) =>
    api.get('/projects', { params }),

  getProject: (id: string) =>
    api.get(`/projects/${id}`),

  createProject: (data: {
    title: string;
    description: string;
    category: string;
    budget: { min: number; max: number; currency?: string; negotiable?: boolean };
    timeline: string;
    deadline?: string;
    skillsRequired?: string[];
    deliverables?: string[];
    projectType?: string;
    coverImage?: string;
    attachments?: Array<{ url: string; name?: string }> | string[];
  }) =>
    api.post('/projects', data),

  updateProject: (id: string, data: any) =>
    api.patch(`/projects/${id}`, data),

  getMyPostedProjects: () =>
    api.get('/projects/my/posted'),

  getProjectApplications: (projectId: string) =>
    api.get(`/projects/${projectId}/applications`),

  applyToProject: (projectId: string, data: {
    coverLetter: string;
    proposedBudget: { amount: number; currency?: string };
    proposedTimeline: string;
    portfolioLinks?: Array<{ url: string; title?: string }>;
  }) =>
    api.post(`/projects/${projectId}/apply`, data),

  getMyApplications: () =>
    api.get('/projects/my/applications'),

  updateApplicationStatus: (applicationId: string, data: { status: 'accepted' | 'rejected'; reviewNotes?: string }) =>
    api.patch(`/projects/applications/${applicationId}`, data),

  payProject: (projectId: string) =>
    api.post(`/projects/${projectId}/pay`),

  submitDeliverable: (projectId: string, data: { url: string; message?: string }) =>
    api.post(`/projects/${projectId}/submit`, data),

  releaseProjectFunds: (projectId: string) =>
    api.post(`/projects/${projectId}/release-funds`),

  sendProjectMessage: (projectId: string, message: string) =>
    api.post(`/projects/${projectId}/messages`, { message }),
};


