import { NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { fullName, email, password, phone } = body;

    if (!fullName || !email || !password) {
      return NextResponse.json(
        { success: false, message: 'Full name, email, and password are required' },
        { status: 400 }
      );
    }

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();
    const cleanPhone = (phone || '').trim();

    if (password.length < 6) {
      return NextResponse.json(
        { success: false, message: 'Password must be at least 6 characters long' },
        { status: 400 }
      );
    }

    // Check existing customer in Supabase
    const { data: existing, error: lookupError } = await supabaseAdmin
      .from('customers')
      .select('id')
      .eq('email', cleanEmail)
      .maybeSingle();

    if (lookupError) {
      console.error('[auth/signup] customer lookup failed', {
        code: lookupError.code,
        message: lookupError.message,
      });
      return NextResponse.json(
        { success: false, message: 'Signup service is temporarily unavailable. Please try again.' },
        { status: 503 }
      );
    }

    if (existing) {
      return NextResponse.json(
        { success: false, message: 'An account with this email already exists. Please sign in to continue.' },
        { status: 409 }
      );
    }

    const customerId = `cust_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const newCustomer = {
      id: customerId,
      full_name: cleanName,
      email: cleanEmail,
      password: password,
      phone: cleanPhone,
      address: '',
      city: '',
      postal_code: '',
      state: '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const { error: insertErr } = await supabaseAdmin.from('customers').insert([newCustomer]);

    if (insertErr) {
      console.error('[auth/signup] customer insert failed', {
        code: insertErr.code,
        message: insertErr.message,
      });
      const isDuplicate = insertErr.code === '23505';
      return NextResponse.json(
        {
          success: false,
          message: isDuplicate
            ? 'An account with this email already exists. Please sign in to continue.'
            : 'Signup service is temporarily unavailable. Please try again.',
        },
        { status: isDuplicate ? 409 : 503 }
      );
    }

    const sessionUser = {
      id: customerId,
      email: cleanEmail,
      fullName: cleanName,
      phone: cleanPhone,
      address: '',
      city: '',
      postalCode: '',
      state: '',
      createdAt: newCustomer.created_at,
    };

    const response = NextResponse.json({
      success: true,
      message: 'Account created successfully',
      user: sessionUser,
    });

    // Set auth cookie
    response.cookies.set('alzair_customer_session', JSON.stringify(sessionUser), {
      httpOnly: false,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 60 * 60 * 24 * 30, // 30 days
    });

    return response;
  } catch (err: unknown) {
    console.error('[auth/signup] unexpected error', err);
    return NextResponse.json(
      { success: false, message: 'Signup service is temporarily unavailable. Please try again.' },
      { status: 503 }
    );
  }
}
