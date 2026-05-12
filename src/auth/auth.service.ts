import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { AppLogger } from '../common/logger/logger.service';
import { MailService } from '../mail/mail.service';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { LoginDto } from './dto/login.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { SignupDto } from './dto/signup.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { User } from './entities/user.entity';

const OTP_TTL_MS = 3 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    private readonly logger: AppLogger,
    private readonly jwtService: JwtService,
    private readonly mailService: MailService,
    @InjectRepository(User) private readonly userRepository: Repository<User>,
  ) {}

  async signup(dto: SignupDto) {
    const { confirmPassword, password, ...rest } = dto;

    if (password !== confirmPassword) {
      throw new BadRequestException(
        'Password and confirm password must be the same',
      );
    }

    const existingUser = await this.userRepository.findOneBy({
      email: rest.email,
    });
    if (existingUser) {
      throw new ConflictException('A user with this email already exists');
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const user = this.userRepository.create({
      ...rest,
      password: hashedPassword,
    });
    await this.userRepository.save(user);

    const code = await this.generateOtp(user);

    this.logger.log('User registered successfully');
    void this.mailService.sendWelcomeEmail(user, code);

    return {
      message: 'Signup successful. Check your email for the verification code.',
      data: this.buildAuthResponse(user),
    };
  }

  async login(dto: LoginDto) {
    const user = await this.userRepository.findOneBy({ email: dto.email });
    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const passwordMatch = await bcrypt.compare(dto.password, user.password);
    if (!passwordMatch) {
      throw new UnauthorizedException('Invalid credentials');
    }

    return {
      message: 'Login successful',
      data: this.buildAuthResponse(user),
    };
  }

  async verifyOtp(dto: VerifyOtpDto) {
    const user = await this.userRepository.findOneBy({ email: dto.email });
    if (!user) {
      throw new BadRequestException('Invalid email or code');
    }

    await this.validateOtp(user, dto.code);

    await this.userRepository.update(user.id, {
      isActive: true,
      generatedCode: null,
      generatedCodeAt: null,
    });

    return { message: 'Account verified successfully' };
  }

  async resendOtp(email: string) {
    const user = await this.userRepository.findOneBy({ email });
    if (!user) {
      return { message: 'If that email exists, a new code has been sent.' };
    }

    if (user.isActive) {
      throw new BadRequestException('Account is already verified');
    }

    const code = await this.generateOtp(user);
    void this.mailService.sendWelcomeEmail(user, code);

    return { message: 'A new verification code has been sent to your email.' };
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    const user = await this.userRepository.findOneBy({ email: dto.email });
    if (!user) {
      return { message: 'If that email exists, a reset code has been sent.' };
    }

    const code = await this.generateOtp(user);
    void this.mailService.sendPasswordResetEmail(user, code);

    return { message: 'If that email exists, a reset code has been sent.' };
  }

  async resetPassword(dto: ResetPasswordDto) {
    if (dto.password !== dto.confirmPassword) {
      throw new BadRequestException(
        'Password and confirm password must be the same',
      );
    }

    const user = await this.userRepository.findOneBy({ email: dto.email });
    if (!user) {
      throw new BadRequestException('Invalid email or code');
    }

    await this.validateOtp(user, dto.code);

    const hashedPassword = await bcrypt.hash(dto.password, 10);
    await this.userRepository.update(user.id, {
      password: hashedPassword,
      generatedCode: null,
      generatedCodeAt: null,
    });

    return { message: 'Password reset successfully' };
  }

  private async validateOtp(user: User, code: string): Promise<void> {
    if (!user.generatedCode || !user.generatedCodeAt) {
      throw new BadRequestException(
        'No verification code found. Please request a new one.',
      );
    }

    const elapsed = Date.now() - new Date(user.generatedCodeAt).getTime();
    if (elapsed > OTP_TTL_MS) {
      await this.userRepository.update(user.id, {
        generatedCode: null,
        generatedCodeAt: null,
      });
      throw new BadRequestException(
        'Verification code has expired. Please request a new one.',
      );
    }

    if (user.generatedCode !== code) {
      throw new BadRequestException('Invalid email or code');
    }
  }

  private async generateOtp(user: User): Promise<string> {
    const code = Math.floor(100000 + Math.random() * 900000).toString();
    await this.userRepository.update(user.id, {
      generatedCode: code,
      generatedCodeAt: new Date(),
    });
    return code;
  }

  private generateToken(user: User): string {
    return this.jwtService.sign({ sub: user.id, email: user.email });
  }

  private buildAuthResponse(user: User) {
    const {
      password: _password,
      generatedCode: _code,
      generatedCodeAt: _codeAt,
      ...safeUser
    } = user;
    const accessToken = this.generateToken(user);
    const payload: { exp: number } = this.jwtService.decode(accessToken);
    return {
      user: safeUser,
      accessToken,
      expires_at: new Date(payload.exp * 1000).toISOString(),
    };
  }
}
