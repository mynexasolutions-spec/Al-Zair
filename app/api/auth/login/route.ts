import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const { email, password } = await req.json();

    if (!email || !password) {
      return NextResponse.json(
        { success: false, message: 'Email and password are required' },
        { status: 400 }
      );
    }

    const cleanEmail = email.trim().toLowerCase();

    // Query Supabase customers table
    const { data, error } = await supabaseAdmin
      .from('customers')
      .select('*')
      .eq('email', cleanEmail)
      .maybeSingle();

    if (error) {
      console.error('[auth/login] customer lookup failed', {
        code: error.code,
        message: error.message,
      });
      return NextResponse.json(
        { success: false, message: 'Login service is temporarily unavailable. Please try again.' },
        { status: 503 }
      );
    }

    if (!data) {
      return NextResponse.json(
        { success: false, message: 'No account found for this email. Please create an account first.' },
        { status: 401 }
      );
    }

    if (data.password !== password) {
      return NextResponse.json(
        { success: false, message: 'The password is incorrect. Please try again.' },
        { status: 401 }
      );
    }

    const foundUser = {
      id: data.id,
      email: data.email,
      fullName: data.full_name || data.fullName || 'Customer',
      phone: data.phone || '',
      address: data.address || '',
      city: data.city || '',
      postalCode: data.postal_code || data.postalCode || '',
      state: data.state || '',
      createdAt: data.created_at,
    };

    const response = NextResponse.json({
      success: true,
      message: 'Login successful',
      user: foundUser,
    });

    // Set customer auth cookie
    response.cookies.set('alzair_customer_session', JSON.stringify(foundUser), {
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30, // 30 days
    });

    return response;
  } catch (err: unknown) {
    console.error('[auth/login] unexpected error', err);
    return NextResponse.json(
      { success: false, message: 'Login service is temporarily unavailable. Please try again.' },
      { status: 503 }
    );
  }
}
