import { Exclude } from 'class-transformer';
import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn()
  id!: string;

  @Column()
  firstName!: string;

  @Column()
  lastName!: string;

  @Column({ unique: true })
  email!: string;

  @Exclude()
  @Column()
  password!: string;

  @Column({ nullable: true })
  phoneNumber!: string;

  @Column({ default: false })
  isActive!: boolean;

  @Exclude()
  @Column({ nullable: true, type: 'varchar' })
  generatedCode!: string | null;

  @Exclude()
  @Column({ nullable: true, type: 'timestamp' })
  generatedCodeAt!: Date | null;

  @Column({ default: () => 'CURRENT_TIMESTAMP' })
  createdAt!: Date;
}
