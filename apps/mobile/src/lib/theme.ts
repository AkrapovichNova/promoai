export const colors = {
  bg: '#0B1020',
  bgSoft: '#101729',
  surface: '#141B2E',
  card: '#182136',
  border: '#243049',
  text: '#F8FAFC',
  muted: '#94A3B8',
  faint: '#64748B',
  accent: '#6366F1',
  accentSoft: '#312E81',
  accent2: '#06B6D4',
  success: '#34D399',
  danger: '#F87171',
  warning: '#FBBF24',
  white: '#FFFFFF',
};

export const radius = { sm: 10, md: 14, lg: 20, pill: 999 };
export const spacing = (n: number) => n * 4;

export const shadow = {
  card: {
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 4,
  },
};

export const contentTypes = ['post', 'story', 'email', 'video_script'] as const;
export const adPlatforms = ['instagram', 'facebook', 'google', 'tiktok', 'telegram', 'vk', 'other'] as const;
export const plannerChannels = ['instagram', 'facebook', 'telegram', 'vk', 'tiktok', 'email', 'blog', 'other'] as const;
export const metricChannels = ['instagram', 'facebook', 'google', 'tiktok', 'telegram', 'vk', 'email', 'other'] as const;
export const tones = ['friendly', 'professional', 'bold', 'playful', 'premium', 'inspiring'] as const;
export const goals = ['awareness', 'traffic', 'leads', 'sales'] as const;
