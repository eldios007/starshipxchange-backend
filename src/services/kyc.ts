import axios from 'axios';
import { query } from '../database';
import { v4 as uuidv4 } from 'uuid';

export class KYCService {
  // Initiate KYC verification using Sumsub
  static async initiateKYC(
    userId: string,
    fullName: string,
    dob: string,
    idType: string,
    idNumber: string
  ) {
    try {
      const kycId = uuidv4();

      // Call Sumsub API
      const response = await axios.post(
        `${process.env.KYC_API_URL}/resources/applicants`,
        {
          externalUserId: userId,
          email: `user${userId}@example.com`,
          phone: '+1234567890',
          fixedInfo: {
            firstName: fullName.split(' ')[0],
            lastName: fullName.split(' ')[1] || '',
            dateOfBirth: dob,
          },
        },
        {
          headers: {
            Authorization: `Bearer ${process.env.KYC_API_KEY}`,
          },
        }
      );

      const applicantId = response.data.id;

      // Store KYC record
      await query(
        `INSERT INTO kyc_records (id, user_id, full_name, date_of_birth, id_type, id_number, verification_status)
         VALUES ($1, $2, $3, $4, $5, $6, 'pending')`,
        [kycId, userId, fullName, dob, idType, idNumber]
      );

      // Get verification link
      const linkResponse = await axios.post(
        `${process.env.KYC_API_URL}/resources/applicants/${applicantId}/generateSdk`,
        {},
        {
          headers: {
            Authorization: `Bearer ${process.env.KYC_API_KEY}`,
          },
        }
      );

      return {
        kycId,
        applicantId,
        verificationUrl: linkResponse.data.url,
      };
    } catch (error) {
      console.error('KYC initiation error:', error);
      throw error;
    }
  }

  // Handle KYC webhook callback
  static async handleKYCCallback(applicantId: string, status: string, verified: boolean) {
    try {
      if (verified) {
        // Update user KYC status
        await query(
          `UPDATE kyc_records SET verification_status = 'approved', verified_at = NOW()
           WHERE user_id IN (SELECT id FROM users WHERE id = $1)`,
          [applicantId]
        );

        await query(
          `UPDATE users SET kyc_status = 'approved', identity_verified = true
           WHERE id = $1`,
          [applicantId]
        );

        return { message: 'KYC approved' };
      } else {
        await query(
          `UPDATE kyc_records SET verification_status = 'rejected'
           WHERE user_id = $1`,
          [applicantId]
        );

        return { message: 'KYC rejected' };
      }
    } catch (error) {
      console.error('KYC callback error:', error);
      throw error;
    }
  }

  // Check if user is KYC verified
  static async isVerified(userId: string): Promise<boolean> {
    try {
      const result = await query('SELECT kyc_status FROM users WHERE id = $1', [userId]);
      return result.rows[0]?.kyc_status === 'approved';
    } catch (error) {
      console.error('KYC verification check error:', error);
      return false;
    }
  }
}
