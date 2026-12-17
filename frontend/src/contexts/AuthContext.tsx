import React, { createContext, useContext, useEffect, useState } from 'react';
import type { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../services/supabase';
import { clearAuthCache } from '../services/api';
import { clearProjectsAccess } from '../services/access';
import { fetchProjects } from '../queries/projects';
import type { Profile, UserRole } from '../types';
import { queryClient } from '../queries/client';

interface AuthState {
  user: User | null;
  profile: Profile | null;
  session: Session | null;
  loading: boolean;
  configured: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, fullName: string, role?: UserRole) => Promise<void>;
  signOut: () => Promise<void>;
  /** Act as another role the user holds (Staff, Sponsor, Team Lead, Super Admin). */
  switchRole: (role: UserRole) => Promise<void>;
}

const AuthContext = createContext<AuthState>({
  user: null,
  profile: null,
  session: null,
  loading: true,
  configured: false,
  signIn: async () => {},
  signUp: async () => {},
  signOut: async () => {},
  switchRole: async () => {},
});

export function useAuth() {
  return useContext(AuthContext);
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const configured = isSupabaseConfigured();

  useEffect(() => {
    if (!configured) {
      setLoading(false);
      return;
    }

    let handledUserId: string | null = null;
    async function handleSession(s: Session | null) {
      setSession(s);
      setUser(s?.user ?? null);
      const nextUserId = s?.user?.id ?? null;
      // Token refreshes and tab focus fire auth events for the same user: skip re-linking
      // memberships and reloading projects/profile, which made pages flash.
      if (nextUserId && nextUserId === handledUserId) return;
      handledUserId = nextUserId;
      if (s?.user) {
        // New sign-in: keep the loading screen until the profile is known, so a forced
        // password change opens straight away instead of after the Dashboard flashes.
        setLoading(true);
        await syncProjectMemberships(s.user.email ?? '', s.access_token);
        void fetchProjects();
        await fetchProfile(s.user.id);
      } else {
        setProfile(null);
        setLoading(false);
      }
    }

    // Get initial session
    supabase.auth.getSession().then(({ data: { session: s } }) => {
      handleSession(s);
    });

    // Listen for auth changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'SIGNED_OUT') queryClient.clear(); // expired session or sign-out in another tab
      handleSession(s);
    });

    return () => subscription.unsubscribe();
  }, [configured]);

  async function fetchProfile(uid: string) {
    try {
      const [{ data, error }, rolesRes, leadRes] = await Promise.all([
        supabase.from('profiles').select('*').eq('id', uid).single(),
        supabase.rpc('my_roles'),
        supabase.from('team_leads').select('team_id').eq('user_id', uid).maybeSingle(),
      ]);
      if (error) throw error;
      const roles = ((rolesRes.data as string[] | null) || []).filter(Boolean) as UserRole[];
      setProfile({
        id: data.id,
        email: data.email ?? '',
        fullName: data.full_name ?? '',
        avatarUrl: data.avatar_url ?? '',
        role: data.role ?? 'member',
        roles: roles.length ? roles : [data.role ?? 'member'],
        isSuperAdmin: !!data.is_super_admin,
        isSponsor: !!data.is_sponsor,
        leadTeamId: (leadRes.data as { team_id?: string } | null)?.team_id ?? null,
        isActive: data.is_active !== false,
        mustChangePassword: !!data.must_change_password,
        createdAt: data.created_at ?? '',
        updatedAt: data.updated_at ?? '',
      });
      if (data.is_active === false) {
        setProfile(null);
        window.setTimeout(() => { void supabase.auth.signOut(); }, 0);
      }
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }

  const signIn = async (email: string, password: string) => {
    const normalizedEmail = email.trim().toLowerCase();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });

    if (error) {
      const msg = String(error.message || '').toLowerCase();
      if (msg.includes('invalid login credentials')) {
        throw new Error('Incorrect email or password, or the account email is not verified yet');
      }
      if (msg.includes('email not confirmed')) {
        throw new Error('Your email is not verified yet. Open the verification email and confirm before signing in.');
      }
      throw new Error(error.message);
    }

    if (data.user) {
      const { data: profileData, error: profileError } = await supabase
        .from('profiles')
        .select('is_active')
        .eq('id', data.user.id)
        .maybeSingle();
      if (!profileError && profileData?.is_active === false) {
        await supabase.auth.signOut();
        throw new Error('ACCOUNT_INACTIVE');
      }
      // A new sign-in starts with the lowest role the person holds.
      await supabase.rpc('reset_active_role');
      clearAuthCache();
      clearProjectsAccess();
      await fetchProfile(data.user.id);
      void fetchProjects();
    }
  };

  const switchRole = async (role: UserRole) => {
    const { error } = await supabase.rpc('switch_role', { p_role: role });
    if (error) throw new Error(error.message.includes('ROLE_NOT_HELD') ? 'You do not hold that role.' : error.message);
    clearAuthCache();
    clearProjectsAccess();
    queryClient.clear();
    if (user) await fetchProfile(user.id);
    void fetchProjects();
  };

  async function syncProjectMemberships(email: string, accessToken: string | undefined) {
    if (!email || !accessToken) return;
    try {
      const response = await fetch('/api/link-member', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      if (!response.ok) {
        const body = await response.text();
        console.warn('link-member failed', response.status, body);
      }
    } catch (e) {
      console.warn('link-member failed', e);
    }
  }

  const signUp = async (email: string, password: string, fullName: string, role: UserRole = 'member') => {
    const normalized = email.trim().toLowerCase();
    // 1. ตรวจสอบ email ใน members (RPC now returns project_id rows)
    const response = await supabase.rpc('validate_member_email', { p_email: normalized });
    const members = (response.data as Array<{ email: string; type: 'internal' | 'client'; project_id?: string }>) || [];
    const memberError = response.error;
    if (memberError || !members || members.length === 0) throw new Error('EMAIL_NOT_ALLOWED');

    const member = members[0];
    // 2. กำหนด role ตาม type
    let allowedRole: UserRole = 'member';
    if (member.type === 'internal') allowedRole = 'member';
    else if (member.type === 'client') allowedRole = 'client';

    // 3. ถ้าเลือก role ไม่ตรง type
    if (role !== allowedRole) throw new Error('ROLE_TYPE_MISMATCH');

    // 4. ห้ามสร้าง admin (redundant, already enforced by allowedRole)

    const { data: signupData, error: signupError } = await supabase.auth.signUp({
      email: normalized,
      password,
      options: { data: { full_name: fullName, role: allowedRole } },
    });
    if (signupError) throw new Error(signupError.message);

    // Only possible when sign-up returns a session (email confirmation off).
    // Otherwise the profile-insert trigger and the first sign-in handle linking.
    const signupToken = signupData?.session?.access_token;
    if (signupToken) {
      await syncProjectMemberships(normalized, signupToken);
    }
  };

  const signOut = async () => {
    clearAuthCache();
    clearProjectsAccess();
    queryClient.clear();
    await supabase.auth.signOut();
    setUser(null);
    setProfile(null);
    setSession(null);
  };

  return (
    <AuthContext.Provider value={{ user, profile, session, loading, configured, signIn, signUp, signOut, switchRole }}>
      {children}
    </AuthContext.Provider>
  );
}
