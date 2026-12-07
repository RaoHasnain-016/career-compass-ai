CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE users (
  user_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  firebase_uid VARCHAR(150) UNIQUE NOT NULL,
  full_name VARCHAR(100) NOT NULL,
  email VARCHAR(150) UNIQUE NOT NULL,
  role VARCHAR(30) NOT NULL DEFAULT 'Student',
  auth_provider VARCHAR(40) NOT NULL DEFAULT 'unknown',
  status VARCHAR(30) DEFAULT 'active',
  photo_url TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE student_profiles (
  profile_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID UNIQUE REFERENCES users(user_id),
  age VARCHAR(10),
  country VARCHAR(80),
  selected_career_id UUID,
  academic_level VARCHAR(50) NOT NULL,
  class_degree VARCHAR(100),
  marks_cgpa NUMERIC(5,2),
  favorite_subjects TEXT[],
  weak_subjects TEXT[],
  interests TEXT[],
  skills TEXT[],
  study_preference TEXT
);

CREATE TABLE careers (
  career_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title VARCHAR(150) NOT NULL,
  field VARCHAR(100) NOT NULL,
  overview TEXT NOT NULL,
  required_education TEXT NOT NULL,
  required_skills TEXT[] NOT NULL,
  required_subjects TEXT[],
  related_interests TEXT[],
  future_scope TEXT,
  difficulty_level VARCHAR(50),
  minimum_marks NUMERIC(5,2) DEFAULT 0,
  status BOOLEAN DEFAULT TRUE
);

CREATE TABLE recommendations (
  recommendation_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(user_id),
  career_id UUID REFERENCES careers(career_id),
  match_score NUMERIC(5,2) NOT NULL,
  explanation TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE recommendation_feedback (
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  career_id UUID NOT NULL REFERENCES careers(career_id) ON DELETE CASCADE,
  feedback VARCHAR(20) NOT NULL,
  PRIMARY KEY (user_id, career_id),
  CONSTRAINT ck_recommendation_feedback_value CHECK (feedback IN ('helpful', 'less_relevant'))
);

CREATE TABLE roadmap_stages (
  stage_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  career_id UUID REFERENCES careers(career_id),
  stage_order INT NOT NULL,
  title VARCHAR(150) NOT NULL,
  description TEXT NOT NULL,
  required_skills TEXT[],
  suggested_resources TEXT[],
  status BOOLEAN DEFAULT TRUE
);

CREATE TABLE learning_resources (
  resource_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title VARCHAR(150) NOT NULL,
  platform VARCHAR(100) NOT NULL,
  url TEXT NOT NULL,
  skill VARCHAR(100) NOT NULL,
  career_field VARCHAR(100),
  difficulty VARCHAR(50),
  resource_type VARCHAR(50),
  is_free BOOLEAN DEFAULT TRUE,
  status BOOLEAN DEFAULT TRUE
);

CREATE TABLE saved_careers (
  saved_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(user_id),
  career_id UUID REFERENCES careers(career_id),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT unique_user_career UNIQUE(user_id, career_id)
);

CREATE TABLE saved_discovery_options (
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  option_id VARCHAR(120) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, option_id)
);

ALTER TABLE saved_discovery_options ENABLE ROW LEVEL SECURITY;

CREATE TABLE chat_messages (
  message_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(user_id),
  question TEXT NOT NULL,
  response TEXT NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_users_email ON users(email);
CREATE INDEX idx_users_firebase_uid ON users(firebase_uid);
CREATE INDEX idx_profiles_user_id ON student_profiles(user_id);
CREATE INDEX idx_resources_skill ON learning_resources(skill);
CREATE INDEX idx_saved_user_id ON saved_careers(user_id);

CREATE TABLE student_updates (
  update_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  category VARCHAR(24) NOT NULL,
  title VARCHAR(180) NOT NULL,
  summary TEXT NOT NULL,
  url VARCHAR(120) NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX ix_student_updates_user_date ON student_updates (user_id, published_at);

CREATE TABLE student_update_reads (
  user_id UUID NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  notification_id VARCHAR(120) NOT NULL,
  read_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, notification_id)
);
