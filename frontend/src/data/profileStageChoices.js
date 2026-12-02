export const profileStagePrompts = {
  school: {
    interests: "Choose the topics and activities you would like to explore at school or after class.",
    skills: "Choose skills you already practise in class, clubs, or small projects.",
    commonInterests: ["Learning by doing", "Working with others"],
    commonSkills: ["Study habits", "Teamwork", "Communication"],
  },
  senior_secondary: {
    interests: "Choose the subjects and projects you want to pursue after this programme.",
    skills: "Choose skills you can use in coursework, projects, or admission preparation.",
    commonInterests: ["Independent projects", "Exploring degree options"],
    commonSkills: ["Independent study", "Presentation", "Critical Thinking"],
  },
  diploma: {
    interests: "Choose the practical work you would like to do in workshops, placements, or a technical role.",
    skills: "Choose skills you can demonstrate in a workshop, lab, placement, or portfolio.",
    commonInterests: ["Work placements", "Hands-on troubleshooting"],
    commonSkills: ["Safety awareness", "Technical documentation", "Teamwork"],
  },
  undergraduate: {
    interests: "Choose the areas you want to explore through electives, internships, or a capstone project.",
    skills: "Choose skills you can demonstrate through coursework, internships, or projects.",
    commonInterests: ["Industry projects", "Internships"],
    commonSkills: ["Project Management", "Professional writing", "Collaboration"],
  },
  postgraduate: {
    interests: "Choose specialist problems you would like to study or work on.",
    skills: "Choose specialist skills you already apply in research or professional work.",
    commonInterests: ["Applied research", "Professional specialisation"],
    commonSkills: ["Academic writing", "Research Methods", "Project leadership"],
  },
  exploring: {
    interests: "Choose the topics and activities you would like to explore.",
    skills: "Choose skills you already use in studies, projects, or work.",
    commonInterests: ["Problem Solving", "Creativity", "Helping People"],
    commonSkills: ["Problem Solving", "Communication", "Teamwork"],
  },
};

// Each field progresses from early exploration to applied or specialist work.
export const stageFieldChoices = {
  Technology: {
    school: { interests: ["Software & apps", "Games & animation", "Robotics", "Technology"], skills: ["Computer basics", "Scratch", "Problem Solving", "Programming"] },
    senior_secondary: { interests: ["Software & apps", "Data & AI", "Cybersecurity", "Web Development"], skills: ["Programming", "Python", "Web Development", "Algorithms"] },
    diploma: { interests: ["Computer networks", "IT support", "Web Development", "Cybersecurity"], skills: ["Network troubleshooting", "Hardware maintenance", "Linux", "Web Development"] },
    undergraduate: { interests: ["Software Engineering", "Data & AI", "Cloud Computing", "Cybersecurity"], skills: ["Programming", "Data Structures & Algorithms", "SQL", "Version control", "Software testing"] },
    postgraduate: { interests: ["Machine Learning", "Distributed systems", "Cybersecurity", "Applied software research"], skills: ["Advanced programming", "Experimental design", "System architecture", "Technical leadership"] },
  },
  Data: {
    school: { interests: ["Mathematics", "Puzzles", "Data & AI"], skills: ["Numeracy", "Reading charts", "Spreadsheets"] },
    senior_secondary: { interests: ["Statistics", "Data & AI", "Research"], skills: ["Statistics", "Python", "Spreadsheets", "Data visualisation"] },
    diploma: { interests: ["Business reporting", "Databases", "Data & AI"], skills: ["SQL", "Excel", "Data cleaning", "Reporting"] },
    undergraduate: { interests: ["Data & AI", "Data Science", "Business analytics"], skills: ["Data Analysis", "Python", "SQL", "Statistics", "Data visualisation"] },
    postgraduate: { interests: ["Machine Learning", "Causal analysis", "Research"], skills: ["Model evaluation", "Statistical modelling", "Data engineering", "Experiment design"] },
  },
  Engineering: {
    school: { interests: ["How things work", "Robotics", "Designing solutions", "Mathematics"], skills: ["Measurements", "Technical Drawing", "Applied Mathematics", "Problem Solving"] },
    senior_secondary: { interests: ["Engineering design", "Physics", "Electronics"], skills: ["Applied Mathematics", "Lab measurement", "Technical Drawing", "Problem Solving"] },
    diploma: { interests: ["Machine maintenance", "Engineering design", "Production systems"], skills: ["Technical Drawing", "CAD / Design", "Workshop Practice", "Equipment inspection"] },
    undergraduate: { interests: ["Engineering design", "Sustainable systems", "Product development"], skills: ["Engineering analysis", "CAD / Design", "Prototyping", "Project Management"] },
    postgraduate: { interests: ["Advanced manufacturing", "Engineering optimisation", "Sustainable systems"], skills: ["Simulation", "Design verification", "Systems engineering", "Technical leadership"] },
  },
  "Health & Science": {
    school: { interests: ["Biology & health", "Helping People", "Science experiments"], skills: ["Scientific observation", "Data recording", "Reading diagrams", "Teamwork"] },
    senior_secondary: { interests: ["Biology & health", "Laboratory science", "Helping People"], skills: ["Lab safety", "Biology", "Chemistry", "Scientific research"] },
    diploma: { interests: ["Healthcare support", "Laboratory practice", "Helping People"], skills: ["Infection prevention", "Data recording", "Basic patient support", "Lab safety"] },
    undergraduate: { interests: ["Public health", "Biomedical science", "Patient care"], skills: ["Critical appraisal", "Scientific research", "Ethics", "Data Analysis"] },
    postgraduate: { interests: ["Clinical research", "Public health policy", "Specialist practice"], skills: ["Evidence synthesis", "Research ethics", "Scientific writing", "Advanced Data Analysis"] },
  },
  Business: {
    school: { interests: ["Entrepreneurship", "Finance", "Selling products"], skills: ["Budgeting", "Spreadsheets", "Presentation", "Numeracy"] },
    senior_secondary: { interests: ["Accounting", "Entrepreneurship", "Marketing"], skills: ["Bookkeeping", "Excel", "Financial literacy", "Presentation"] },
    diploma: { interests: ["Business operations", "Customer service", "Accounting"], skills: ["Inventory management", "Excel", "Bookkeeping", "Business correspondence"] },
    undergraduate: { interests: ["Finance", "Marketing", "Management", "Business analytics"], skills: ["Financial analysis", "Data Analysis", "Market research", "Project Management"] },
    postgraduate: { interests: ["Business strategy", "Management", "Organisational development"], skills: ["Strategic planning", "Advanced financial analysis", "Leadership", "Decision modelling"] },
  },
  Design: {
    school: { interests: ["Visual storytelling", "Drawing", "Creativity"], skills: ["Sketching", "Colour & composition", "Creative tools", "Presentation"] },
    senior_secondary: { interests: ["Graphic Design", "Media", "Visual storytelling"], skills: ["Design", "Image editing", "Portfolio building", "Typography"] },
    diploma: { interests: ["Digital design", "Content creation", "Production design"], skills: ["Design software", "Layout", "Portfolio building", "Client communication"] },
    undergraduate: { interests: ["User experience", "Digital products", "Creative direction"], skills: ["User research", "Prototyping", "Design", "Portfolio building"] },
    postgraduate: { interests: ["Inclusive design", "Design research", "Creative direction"], skills: ["Design research", "Accessibility evaluation", "Design strategy", "Portfolio critique"] },
  },
  Architecture: {
    school: { interests: ["Buildings & spaces", "Design", "Model making"], skills: ["Sketching", "Geometry", "Measurements"] },
    senior_secondary: { interests: ["Built environment", "Sustainability", "Spatial design"], skills: ["Technical Drawing", "Geometry", "Portfolio building"] },
    diploma: { interests: ["Construction drawings", "Drafting", "Model making"], skills: ["CAD / Design", "Technical Drawing", "Building materials", "Measurements"] },
    undergraduate: { interests: ["Urban design", "Sustainable buildings", "Architecture"], skills: ["Building information modelling", "Design studio practice", "Site analysis", "Portfolio building"] },
    postgraduate: { interests: ["Urban design", "Heritage conservation", "Building performance"], skills: ["Spatial analysis", "Design research", "Building performance analysis"] },
  },
  Law: {
    school: { interests: ["Justice & policy", "Reading & writing", "Debate"], skills: ["Reading comprehension", "Argument building", "Public speaking"] },
    senior_secondary: { interests: ["Justice & policy", "Civics", "Debate"], skills: ["Essay writing", "Source evaluation", "Critical Thinking"] },
    diploma: { interests: ["Legal administration", "Community advocacy", "Justice & policy"], skills: ["Record keeping", "Professional writing", "Source evaluation"] },
    undergraduate: { interests: ["Legal research", "Justice & policy", "Advocacy"], skills: ["Legal writing", "Case analysis", "Research", "Ethics"] },
    postgraduate: { interests: ["Legal specialisation", "Policy design", "Justice & policy"], skills: ["Advanced legal research", "Comparative analysis", "Policy writing"] },
  },
  "Social Sciences": {
    school: { interests: ["Society & culture", "Reading & writing", "Helping People"], skills: ["Listening", "Essay writing", "Presentation"] },
    senior_secondary: { interests: ["Psychology", "Social impact", "Society & culture"], skills: ["Source evaluation", "Survey design", "Critical Thinking"] },
    diploma: { interests: ["Community services", "Social impact", "Helping People"], skills: ["Active listening", "Report writing", "Community outreach"] },
    undergraduate: { interests: ["Social research", "Public policy", "Social impact"], skills: ["Research", "Data Analysis", "Interviewing", "Ethics"] },
    postgraduate: { interests: ["Policy evaluation", "Social research", "Community development"], skills: ["Qualitative analysis", "Programme evaluation", "Research ethics"] },
  },
  Education: {
    school: { interests: ["Teaching", "Helping People", "Learning games"], skills: ["Presentation", "Listening", "Peer support"] },
    senior_secondary: { interests: ["Peer tutoring", "Teaching", "Learning design"], skills: ["Public speaking", "Feedback", "Study planning"] },
    diploma: { interests: ["Classroom support", "Teaching", "Learning materials"], skills: ["Lesson planning", "Presentation", "Learning material design"] },
    undergraduate: { interests: ["Teaching", "Curriculum design", "Inclusive education"], skills: ["Lesson planning", "Assessment design", "Classroom observation"] },
    postgraduate: { interests: ["Teaching & academia", "Education research", "Curriculum design"], skills: ["Instructional design", "Curriculum evaluation", "Teaching assessment"] },
  },
  "Media & Communication": {
    school: { interests: ["Storytelling", "Photography", "School media"], skills: ["Writing", "Photography basics", "Presentation"] },
    senior_secondary: { interests: ["Journalism", "Video production", "Storytelling"], skills: ["Interviewing", "Video editing", "Writing"] },
    diploma: { interests: ["Content creation", "Audio production", "Media"], skills: ["Video editing", "Audio editing", "Production planning"] },
    undergraduate: { interests: ["Digital media", "Communication strategy", "Journalism"], skills: ["Research", "Fact-checking", "Content creation", "Media production"] },
    postgraduate: { interests: ["Media research", "Strategic communication", "Media policy"], skills: ["Audience analysis", "Media research", "Communication strategy"] },
  },
  Research: {
    school: { interests: ["Science experiments", "Nature", "Problem Solving"], skills: ["Scientific observation", "Recording results", "Reading charts"] },
    senior_secondary: { interests: ["Laboratory science", "Science", "Research"], skills: ["Lab safety", "Data recording", "Scientific research"] },
    diploma: { interests: ["Laboratory practice", "Quality testing", "Applied science"], skills: ["Equipment calibration", "Lab measurement", "Technical documentation"] },
    undergraduate: { interests: ["Research", "Scientific experiments", "Data & AI"], skills: ["Research Methods", "Data Analysis", "Literature review", "Statistics"] },
    postgraduate: { interests: ["Applied research", "Teaching & academia", "Research"], skills: ["Research Methods", "Reproducible analysis", "Academic writing", "Research ethics"] },
  },
};

export const diplomaProgrammeChoices = {
  "Civil Technology": { interests: ["Surveying", "Construction", "Site supervision"], skills: ["Site surveying", "Quantity estimation", "Materials testing"] },
  "Electrical Technology": { interests: ["Power systems", "Electrical installation", "Renewable energy"], skills: ["Circuit testing", "Electrical drawings", "Wiring inspection"] },
  "Mechanical Technology": { interests: ["Machine maintenance", "Manufacturing", "Workshop practice"], skills: ["Machine operation", "Mechanical measurements", "Maintenance planning"] },
  "Computer / IT Technology": { interests: ["Computer networks", "IT support", "Web Development"], skills: ["Network troubleshooting", "Hardware maintenance", "Programming"] },
  "Electronics Technology": { interests: ["Embedded systems", "Electronics", "Automation"], skills: ["Circuit testing", "Soldering", "Microcontroller programming"] },
  "Architecture Technology": { interests: ["Construction drawings", "Building design", "Model making"], skills: ["CAD / Design", "Technical Drawing", "Building information modelling"] },
};
