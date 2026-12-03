import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { adminStyles as styles } from './adminStyles';

interface AddUserOtpModalProps {
  visible: boolean;
  onClose: () => void;
  otpStep: 'form' | 'otp';
  onBackToForm: () => void;
  newEmail: string;
  onChangeEmail: (v: string) => void;
  newName: string;
  onChangeName: (v: string) => void;
  newPassword: string;
  onChangePassword: (v: string) => void;
  newRole: 'USER' | 'ADMIN';
  onChangeRole: (r: 'USER' | 'ADMIN') => void;
  otpCode: string;
  onChangeOtp: (v: string) => void;
  otpCooldown: number;
  isSendingOtp: boolean;
  isSubmittingNewUser: boolean;
  onRequestOtp: () => void;
  onCreateUser: () => void;
}

export function AddUserOtpModal({
  visible,
  onClose,
  otpStep,
  onBackToForm,
  newEmail,
  onChangeEmail,
  newName,
  onChangeName,
  newPassword,
  onChangePassword,
  newRole,
  onChangeRole,
  otpCode,
  onChangeOtp,
  otpCooldown,
  isSendingOtp,
  isSubmittingNewUser,
  onRequestOtp,
  onCreateUser,
}: AddUserOtpModalProps) {
  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>
              {otpStep === 'form' ? 'Thêm Người Dùng Mới (Bước 1/2)' : 'Xác Thực Mã OTP Email (Bước 2/2)'}
            </Text>
            <Pressable onPress={onClose}>
              <Ionicons name="close" size={22} color="#64748B" />
            </Pressable>
          </View>

          {otpStep === 'form' ? (
            <>
              <Text style={styles.inputLabel}>Email đăng nhập (Nhận mã xác thực OTP) *</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="vi-du@gmail.com"
                placeholderTextColor="#94A3B8"
                autoCapitalize="none"
                keyboardType="email-address"
                value={newEmail}
                onChangeText={onChangeEmail}
              />

              <Text style={styles.inputLabel}>Tên hiển thị</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="Nguyễn Văn A"
                placeholderTextColor="#94A3B8"
                value={newName}
                onChangeText={onChangeName}
              />

              <Text style={styles.inputLabel}>Mật khẩu ban đầu (tối thiểu 6 ký tự) *</Text>
              <TextInput
                style={styles.modalInput}
                placeholder="••••••"
                placeholderTextColor="#94A3B8"
                secureTextEntry
                value={newPassword}
                onChangeText={onChangePassword}
              />

              <Text style={styles.inputLabel}>Vai trò hệ thống</Text>
              <View style={styles.roleSelectRow}>
                <Pressable
                  style={[styles.roleOptionBtn, newRole === 'USER' && styles.roleOptionBtnActive]}
                  onPress={() => onChangeRole('USER')}
                >
                  <Text
                    style={[
                      styles.roleOptionText,
                      newRole === 'USER' && styles.roleOptionTextActive,
                    ]}
                  >
                    Thành viên (USER)
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.roleOptionBtn, newRole === 'ADMIN' && styles.roleOptionBtnActive]}
                  onPress={() => onChangeRole('ADMIN')}
                >
                  <Text
                    style={[
                      styles.roleOptionText,
                      newRole === 'ADMIN' && styles.roleOptionTextActive,
                    ]}
                  >
                    Quản trị viên (ADMIN)
                  </Text>
                </Pressable>
              </View>

              <View style={styles.modalFooter}>
                <Pressable style={styles.modalCancelBtn} onPress={onClose}>
                  <Text style={styles.modalCancelText}>Hủy</Text>
                </Pressable>
                <Pressable
                  style={styles.modalSubmitBtn}
                  onPress={onRequestOtp}
                  disabled={isSendingOtp}
                >
                  {isSendingOtp ? (
                    <ActivityIndicator size="small" color="#FFF" />
                  ) : (
                    <Text style={styles.modalSubmitText}>Gửi mã xác thực OTP</Text>
                  )}
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <View style={styles.otpNoticeBanner}>
                <Ionicons name="mail-open-outline" size={20} color="#2563EB" style={{ marginRight: 10 }} />
                <Text style={styles.otpNoticeText}>
                  Hệ thống đã gửi mã xác thực 6 chữ số đến email{' '}
                  <Text style={{ fontWeight: '700' }}>{newEmail.trim().toLowerCase()}</Text>. Vui lòng hỏi
                  chủ tài khoản cung cấp mã OTP để xác nhận tạo tài khoản.
                </Text>
              </View>

              <Text style={styles.inputLabel}>Mã xác thực OTP (6 chữ số) *</Text>
              <TextInput
                style={[styles.modalInput, styles.otpInput]}
                placeholder="123456"
                placeholderTextColor="#94A3B8"
                keyboardType="number-pad"
                maxLength={6}
                value={otpCode}
                onChangeText={onChangeOtp}
              />

              <Pressable
                style={styles.resendOtpBtn}
                onPress={onRequestOtp}
                disabled={otpCooldown > 0 || isSendingOtp}
              >
                <Text style={[styles.resendOtpText, otpCooldown > 0 && { color: '#94A3B8' }]}>
                  {otpCooldown > 0 ? `Gửi lại mã sau ${otpCooldown}s` : 'Chưa nhận được? Gửi lại mã OTP'}
                </Text>
              </Pressable>

              <View style={styles.modalFooter}>
                <Pressable style={styles.modalCancelBtn} onPress={onBackToForm}>
                  <Text style={styles.modalCancelText}>Quay lại</Text>
                </Pressable>
                <Pressable
                  style={styles.modalSubmitBtn}
                  onPress={onCreateUser}
                  disabled={isSubmittingNewUser}
                >
                  {isSubmittingNewUser ? (
                    <ActivityIndicator size="small" color="#FFF" />
                  ) : (
                    <Text style={styles.modalSubmitText}>Xác nhận & Tạo</Text>
                  )}
                </Pressable>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}
