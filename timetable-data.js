/* =============================================================
   timetable-data.js — Official IIT Mandi course schedule, Aug–Nov 2026
   GENERATED FILE — do not edit by hand.
   Source: Final Time Table Aug-Nov 2026.xlsx
   Regenerate: node scripts/build-timetable-data.mjs

   Imported by bare specifier, so it is registered in _headers
   (max-age=0, must-revalidate) and sw.js FORCE_RELOAD.
   ============================================================= */

export const TT_META = {"term":"Aug–Nov 2026","source":"Final Time Table Aug-Nov 2026.xlsx","rideMins":10};

/* Days: 1 = Monday … 5 = Friday. Times are "HH:MM" 24h.
   `optional: true` marks the 4th lecture — the sheet notes the free slot
   "may be used for 4th lecture/tutorial classes", so it is not guaranteed. */
export const SLOT_GRID = {"A":[{"d":1,"s":"08:00","e":"08:50"},{"d":2,"s":"11:00","e":"11:50"},{"d":4,"s":"09:00","e":"09:50"},{"d":5,"s":"12:00","e":"12:50","optional":true}],"B":[{"d":1,"s":"09:00","e":"09:50"},{"d":2,"s":"12:00","e":"12:50"},{"d":4,"s":"10:00","e":"10:50"},{"d":3,"s":"17:00","e":"17:50","optional":true}],"C":[{"d":1,"s":"10:00","e":"10:50"},{"d":3,"s":"08:00","e":"08:50"},{"d":4,"s":"11:00","e":"11:50"},{"d":2,"s":"17:00","e":"17:50","optional":true}],"D":[{"d":1,"s":"11:00","e":"11:50"},{"d":3,"s":"09:00","e":"09:50"},{"d":4,"s":"12:00","e":"12:50"}],"E":[{"d":1,"s":"12:00","e":"12:50"},{"d":3,"s":"11:00","e":"11:50"},{"d":5,"s":"09:00","e":"09:50"},{"d":4,"s":"17:00","e":"17:50","optional":true}],"F":[{"d":2,"s":"08:00","e":"08:50"},{"d":3,"s":"10:00","e":"10:50"},{"d":5,"s":"11:00","e":"11:50"},{"d":1,"s":"17:00","e":"17:50","optional":true}],"G":[{"d":2,"s":"09:00","e":"09:50"},{"d":4,"s":"08:00","e":"08:50"},{"d":5,"s":"10:00","e":"10:50"}],"H":[{"d":2,"s":"10:00","e":"10:50"},{"d":3,"s":"12:00","e":"12:50"},{"d":5,"s":"08:00","e":"08:50"}]};

/* First-year Institute Core grid — a SEPARATE letter namespace from SLOT_GRID. */
export const IC_SLOT_GRID = {"G":[{"d":1,"s":"09:00","e":"09:50"},{"d":3,"s":"09:00","e":"09:50"},{"d":5,"s":"09:00","e":"09:50"}],"A":[{"d":1,"s":"10:00","e":"10:50"},{"d":3,"s":"10:00","e":"10:50"},{"d":5,"s":"10:00","e":"10:50"}],"C":[{"d":1,"s":"11:00","e":"11:50"},{"d":3,"s":"11:00","e":"11:50"}],"F":[{"d":1,"s":"12:00","e":"12:50"},{"d":3,"s":"12:00","e":"12:50"},{"d":5,"s":"12:00","e":"12:50"}],"B":[{"d":2,"s":"10:00","e":"10:50"},{"d":4,"s":"10:00","e":"10:50"}],"D":[{"d":2,"s":"11:00","e":"11:50"},{"d":4,"s":"11:00","e":"11:50"}],"E":[{"d":2,"s":"12:00","e":"12:50"},{"d":4,"s":"12:00","e":"12:50"},{"d":5,"s":"11:00","e":"11:50"}]};

export const LAB_SLOT_GRID = {"L1":{"d":1,"s":"14:00","e":"17:00"},"L2":{"d":2,"s":"14:00","e":"17:00"},"L3":{"d":3,"s":"14:00","e":"17:00"},"L4":{"d":4,"s":"14:00","e":"17:00"},"L5":{"d":5,"s":"14:00","e":"17:00"}};

/* IC lab groups: G1–G4 (1st sem, IC-152), H1–H4 (3rd sem, IC-222P). */
export const IC_LAB_GROUPS = {"G1":{"d":1,"s":"14:00","e":"17:00","room":"A10 PC Lab / A11 PC Lab"},"H1":{"d":1,"s":"14:00","e":"17:00","room":"A11 Physics Lab"},"G2":{"d":2,"s":"14:00","e":"17:00","room":"A10 PC Lab / A11 PC Lab"},"H2":{"d":2,"s":"14:00","e":"17:00","room":"A11 Physics Lab"},"G3":{"d":3,"s":"14:00","e":"17:00","room":"A10 PC Lab / A11 PC Lab"},"H3":{"d":3,"s":"14:00","e":"17:00","room":"A11 Physics Lab"},"G4":{"d":4,"s":"14:00","e":"17:00","room":"A10 PC Lab / A11 PC Lab"},"H4":{"d":4,"s":"14:00","e":"17:00","room":"A11 Physics Lab"}};

/* kind: "lec" = slotted A–H · "lab" = lab slot · "free" = FREE SLOT n ·
   "none" = NO SLOT (projects, internships, MBA, seminars).
   campus: "N" | "S" | "" (unknown). */
export const COURSES = [
  {"code":"BE-310","raw":"BE-310_NEW","name":"Biomaterials","credits":4,"faculty":"Sumit Murab","kind":"lec","room":"A10-1A","campus":"N","slot":"A"},
  {"code":"BY-530","raw":"BY-530_NEW","name":"Advanced Cell and Molecular Biology","credits":3,"faculty":"Amit Prasad","kind":"lec","room":"A5-1","campus":"S","slot":"A"},
  {"code":"CE-511","raw":"CE-511_NEW","name":"Structural Dynamics with Application to Earthquake Engineering","credits":3,"faculty":"Shashank Pathak","kind":"lec","room":"A13-2B","campus":"N","slot":"A"},
  {"code":"CE-521","raw":"CE-521_NEW","name":"Ecology and Environment Microbiology","credits":4,"faculty":"Rajneesh Sharma","kind":"lec","room":"A5-3","campus":"S","slot":"A"},
  {"code":"CY-562","raw":"CY-562_New","name":"Stereochemistry of organic compounds","credits":3,"faculty":"Subrata Ghosh","kind":"lec","room":"A5-4","campus":"S","slot":"A"},
  {"code":"DS-413","raw":"DS-413_NEW","name":"Introduction to Statistical Learning","credits":4,"faculty":"Aditya Nigam","kind":"lec","room":"A17-2B","campus":"N","slot":"A"},
  {"code":"EE-261","raw":"EE-261_NEW","name":"Electrical Systems Around Us","credits":3,"faculty":"Moumita Das","kind":"lec","room":"A17-1A","campus":"N","slot":"A"},
  {"code":"EE-326","raw":"EE-326_NEW","name":"Computer Organization and Processor Architecture Design","credits":4,"faculty":"Srinivasu Bodapati","kind":"lec","room":"A17-1B","campus":"N","slot":"A"},
  {"code":"EP-302","raw":"EP-302_NEW","name":"Computational Methods for Engineering","credits":3,"faculty":"Arko Roy","kind":"lec","room":"A17-1C","campus":"N","slot":"A"},
  {"code":"HS-357","raw":"HS-357_New","name":"Creative Writing","credits":3,"faculty":"Manu V. Devadevan","kind":"lec","room":"A14-3A","campus":"N","slot":"A"},
  {"code":"HS-506","raw":"HS-506_New","name":"Population Studies","credits":3,"faculty":"Karan Rai","kind":"lec","room":"CL-1","campus":"S","slot":"A"},
  {"code":"HS-525","raw":"HS-525_NEW","name":"History of Development Thought","credits":3,"faculty":"Ramna Devi Thakur","kind":"lec","room":"A5-2","campus":"S","slot":"A"},
  {"code":"IK-519","raw":"IK-519_New","name":"Introduction to Indian Classical Music","credits":3,"faculty":"P. Nirmal Harish","kind":"lec","room":"CL-3","campus":"S","slot":"A"},
  {"code":"MA-210","raw":"MA-210_NEW","name":"Real and Complex Analysis","credits":3,"faculty":"Saswata Adhikari","kind":"lec","room":"A13-2C","campus":"N","slot":"A"},
  {"code":"MA-511","raw":"MA-511_NEW","name":"Real Analysis","credits":4,"faculty":"Sampat Kumar Sharma","kind":"lec","room":"A13-2D","campus":"N","slot":"A"},
  {"code":"ME-305","raw":"ME-305_NEW","name":"Design of Machine Elements","credits":4,"faculty":"Rajeev Kumar","kind":"lec","room":"A13-2A","campus":"N","slot":"A"},
  {"code":"MT-201","raw":"MT-201_NEW","name":"Physics of Solids","credits":3,"faculty":"Viswanath Balakrishnan","kind":"lec","room":"A10-1B","campus":"N","slot":"A"},
  {"code":"MT-302","raw":"MT-302_New","name":"Transport Phenomena","credits":3,"faculty":"Sarthak Nag","kind":"lec","room":"A10-3A","campus":"N","slot":"A"},
  {"code":"QT-509","raw":"QT-509_New","name":"Engineering Foundations of Quantum Technologies","credits":3,"faculty":"Priyank Singh","kind":"lec","room":"A1-3","campus":"S","slot":"A"},
  {"code":"BE-202","raw":"BE-202_New","name":"Molecular Biology and Biochemistry","credits":4,"faculty":"Baskar Bakthavachalu","kind":"lec","room":"A10-3A","campus":"N","slot":"B"},
  {"code":"BY-537","raw":"BY-537_NEW","name":"Computational Biology-1","credits":4,"faculty":"Tulika Prakash Srivastava","kind":"lec","room":"A5-1","campus":"S","slot":"B"},
  {"code":"CE-252","raw":"CE-252_New","name":"Geology and Geomorphology","credits":3,"faculty":"Dericks Praise Shukla","kind":"lec","room":"A13-2C","campus":"N","slot":"B"},
  {"code":"CE-352","raw":"CE-352_NEW","name":"Transportation Engineering","credits":3,"faculty":"Anshu Bamney","kind":"lec","room":"A13-2B","campus":"N","slot":"B"},
  {"code":"CE-555","raw":"CE-555_NEW","name":"Advanced Design of Structures","credits":3,"faculty":"Kaustav Sarkar","kind":"lec","room":"A14-3B","campus":"N","slot":"B"},
  {"code":"CS-208","raw":"CS-208_New","name":"Mathematical Foundations of Computer Science","credits":4,"faculty":"Jinesh C Machchhar","kind":"lec","room":"A13-1A","campus":"N","slot":"B"},
  {"code":"CS-304","raw":"CS-304_New","name":"Formal Languages and Automata Theory","credits":3,"faculty":"Kumar Sambhav Pandey","kind":"lec","room":"A13-2D","campus":"N","slot":"B"},
  {"code":"CS-660","raw":"CS-660_NEW","name":"Data Mining for Decision Making","credits":4,"faculty":"Varun Dutt","kind":"lec","room":"CL-2","campus":"S","slot":"B"},
  {"code":"CY-303","raw":"CY-303_NEW","name":"Fundamentals of Inorganic Chemistry","credits":3,"faculty":"Venkata Krishnan","kind":"lec","room":"A10-3B","campus":"N","slot":"B"},
  {"code":"CY-531","raw":"CY-531_NEW","name":"Organic Reactions and Mechanisms","credits":3,"faculty":"Amit Balkrishna Pawar","kind":"lec","room":"A5-4","campus":"S","slot":"B"},
  {"code":"DS-313","raw":"DS-313_NEW","name":"Statistical Foundations for Data Science","credits":4,"faculty":"Aditya Nigam","kind":"lec","room":"A17-2B","campus":"N","slot":"B"},
  {"code":"EE-203","raw":"EE-203_New","name":"NETWORK THEORY","credits":3,"faculty":"Pratim Kundu","kind":"lec","room":"A17-1A","campus":"N","slot":"B"},
  {"code":"EE-508","raw":"EE-508_NEW","name":"Fundamentals of Electric Drives","credits":3,"faculty":"Himanshu Misra","kind":"lec","room":"A17-1B","campus":"N","slot":"B"},
  {"code":"EE-517","raw":"EE-517_NEW","name":"Wireless Communications and Networking","credits":3,"faculty":"Sourav Dutta","kind":"lec","room":"A17-2E","campus":"N","slot":"B"},
  {"code":"HS-351","raw":"HS-351_NEW","name":"Popular Fiction","credits":3,"faculty":"Vadakkan Neethi Alexander","kind":"lec","room":"A14-3A","campus":"N","slot":"B"},
  {"code":"HS-510","raw":"HS-510_NEW","name":"Essentials of Entrepreneurship","credits":3,"faculty":"Satvasheel Ramesh Powar","kind":"lec","room":"A1-NKN","campus":"S","slot":"B"},
  {"code":"HS-522","raw":"HS-522_New","name":"Research Methodology in the Social Sciences","credits":4,"faculty":"Rajeshwari Dutt","kind":"lec","room":"CL-4","campus":"S","slot":"B"},
  {"code":"IK-521","raw":"IK-521_New","name":"Connecting Indian music with life","credits":4,"faculty":"Archi Banerjee","kind":"lec","room":"A1-3","campus":"S","slot":"B"},
  {"code":"MA-513","raw":"MA-513_NEW","name":"Ordinary Differential Equations","credits":4,"faculty":"Syed Abbas","kind":"lec","room":"A13-2A","campus":"N","slot":"B"},
  {"code":"ME-210","raw":"ME-210_New","name":"Fluid Mechanics","credits":3,"faculty":"Pydi Anil Kishan","kind":"lec","room":"A10-1A","campus":"N","slot":"B"},
  {"code":"ME-315","raw":"ME-315_NEW","name":"Manufacturing Engineering-II","credits":3,"faculty":"Deepak Deelip Patil","kind":"lec","room":"A10-1B","campus":"N","slot":"B"},
  {"code":"MT-304","raw":"MT-304_New","name":"Mechanical Behaviour of Materials","credits":4,"faculty":"Sandeep Sahu","kind":"lec","room":"A10-2A","campus":"N","slot":"B"},
  {"code":"PH-512","raw":"PH-512_NEW","name":"Classical Mechanics","credits":4,"faculty":"Prasanth P. Jose","kind":"lec","room":"SC-NKN","campus":"S","slot":"B"},
  {"code":"VL-402","raw":"VL-402_New","name":"RF IC Design","credits":3,"faculty":"Animesh Biswas","kind":"lec","room":"A17-1C","campus":"N","slot":"B"},
  {"code":"HS-546_1","raw":"HS-546_1_New","name":"Readings in World Literature","credits":3,"faculty":"Thirthankar Chakraborty","kind":"lec","room":"A5-2","campus":"S","slot":"G"},
  {"code":"BE-303","raw":"BE-303_NEW","name":"Applied Biostatistics","credits":4,"faculty":"Kharerin Hungyo","kind":"lec","room":"A10-1A","campus":"N","slot":"C"},
  {"code":"BY-513","raw":"BY-513_NEW","name":"Cellular Bioprocess Technology","credits":3,"faculty":"Lokeshkumar Pisaram Ramteke","kind":"lec","room":"A5-1","campus":"S","slot":"C"},
  {"code":"CE-310","raw":"CE-310_New","name":"Strength of Materials and Structures","credits":3,"faculty":"Subhamoy Sen","kind":"lec","room":"A13-2A","campus":"N","slot":"C"},
  {"code":"CE-502","raw":"CE-502_NEW","name":"Groundwater Flow and Contaminant Transport","credits":3,"faculty":"Akhilesh Paswan","kind":"lec","room":"A5-2","campus":"S","slot":"C"},
  {"code":"CS-212","raw":"CS-212_New","name":"Design of Algorithms","credits":4,"faculty":"Gaurav Sood","kind":"lec","room":"A13-1A","campus":"N","slot":"C"},
  {"code":"CS-241","raw":"CS-241_NEW","name":"Introduction to Cryptography","credits":3,"faculty":"Rajendra Kumar Ray","kind":"lec","room":"A13-2B","campus":"N","slot":"C"},
  {"code":"CS-312","raw":"CS-312_NEW","name":"Operating System","credits":4,"faculty":"Padmanabhan Rajan","kind":"lec","room":"A17-1A","campus":"N","slot":"C"},
  {"code":"CS-514","raw":"CS-514_NEW","name":"Data Structures and Algorithms -II","credits":4,"faculty":"Varunkumar Jayapaul","kind":"lec","room":"CL-2","campus":"S","slot":"C"},
  {"code":"CY-301","raw":"CY-301_NEW","name":"Principles and Theories of Physical Chemistry","credits":3,"faculty":"Aniruddha Chakraborty","kind":"lec","room":"A10-2A","campus":"N","slot":"C"},
  {"code":"CY-514","raw":"CY-514_NEW","name":"Chemical and Statistical Thermodynamics","credits":3,"faculty":"Aditi Halder","kind":"lec","room":"A5-4","campus":"S","slot":"C"},
  {"code":"CY-533","raw":"CY-533_NEW","name":"Chemistry of Main Group Elements","credits":3,"faculty":"Pradeep C Parameswaran","kind":"lec","room":"CL-1","campus":"S","slot":"C"},
  {"code":"EE-302","raw":"EE-302_New","name":"Control Systems","credits":4,"faculty":"Akhilanand Pati Tiwari","kind":"lec","room":"A17-2B","campus":"N","slot":"C"},
  {"code":"EE-528","raw":"EE-528_NEW","name":"Modelling and Analysis of Electrical Machines","credits":3,"faculty":"Dwijasish Das","kind":"lec","room":"A17-1C","campus":"N","slot":"C"},
  {"code":"EE-621","raw":"EE-621_New","name":"Radiating Systems","credits":4,"faculty":"Mohit Mishra","kind":"lec","room":"A10-2B","campus":"N","slot":"C"},
  {"code":"EP-301","raw":"EP-301_New","name":"Engineering Mathematics - 2","credits":4,"faculty":"Harsh Soni","kind":"lec","room":"A17-1D","campus":"N","slot":"C"},
  {"code":"HS-202_2","raw":"HS-202_2_New","name":"Principles of Economics","credits":3,"faculty":"Ramna Devi Thakur","kind":"lec","room":"A14-3A","campus":"N","slot":"C"},
  {"code":"HS-526","raw":"HS-526_NEW","name":"Human Geography: A Western Himalayan Perspective","credits":3,"faculty":"Nilamber Chhetri","kind":"lec","room":"A1-3","campus":"S","slot":"C"},
  {"code":"HS-547","raw":"HS-547_New","name":"Philosophy of Texts and Narratives","credits":3,"faculty":"Saumya Malviya","kind":"lec","room":"A1-NKN","campus":"S","slot":"C"},
  {"code":"IK-520","raw":"IK-520_New","name":"Foundations of IKS in Music","credits":4,"faculty":"P. Nirmal Harish","kind":"lec","room":"A17-1E","campus":"N","slot":"C"},
  {"code":"MA-512","raw":"MA-512_NEW","name":"Linear Algebra","credits":4,"faculty":"Samir Shukla","kind":"lec","room":"A13-2D","campus":"N","slot":"C"},
  {"code":"ME-212","raw":"ME-212_New","name":"Product Manufacturing Technology","credits":3,"faculty":"Sanasam Sunderlal Singh","kind":"lec","room":"A17-1B","campus":"N","slot":"C"},
  {"code":"PH-511","raw":"PH-511_NEW","name":"Mathematical Physics","credits":4,"faculty":"Krishna Mohan Parattu","kind":"lec","room":"SC-NKN","campus":"S","slot":"C"},
  {"code":"VL-401","raw":"VL-401_New","name":"RTL Design and Verification","credits":3,"faculty":"Bikram Paul","kind":"lec","room":"A13-2C","campus":"N","slot":"C"},
  {"code":"AR-523","raw":"AR-523_New","name":"Robot Manipulators","credits":3,"faculty":"Deepak Raina","kind":"lec","room":"A5-1","campus":"S","slot":"D"},
  {"code":"BY-505","raw":"BY-505_New","name":"NanoBiotechnology","credits":3,"faculty":"Amit Jaiswal","kind":"lec","room":"A5-2","campus":"S","slot":"D"},
  {"code":"CE-351","raw":"CE-351_NEW","name":"Design of Reinforced Concrete Structures","credits":3,"faculty":"Sandip Kumar Saha","kind":"lec","room":"A13-2A","campus":"N","slot":"D"},
  {"code":"CE-524","raw":"CE-524_NEW","name":"Applied Hydroclimatology","credits":3,"faculty":"Vivek Gupta","kind":"lec","room":"A13-2B","campus":"N","slot":"D"},
  {"code":"CE-557","raw":"CE-557_NEW","name":"Solid Mechanics in Structural Engineering","credits":3,"faculty":"Shivang Shekhar","kind":"lec","room":"A14-3B","campus":"N","slot":"D"},
  {"code":"CS-305","raw":"CS-305_NEW","name":"Artificial Intelligence","credits":3,"faculty":"Varun Dutt","kind":"lec","room":"A13-1A","campus":"N","slot":"D"},
  {"code":"CY-302","raw":"CY-302_NEW","name":"Principles of Organic Chemistry","credits":3,"faculty":"Subrata Ghosh","kind":"lec","room":"A10-2A","campus":"N","slot":"D"},
  {"code":"CY-512","raw":"CY-512_NEW","name":"Advanced Quantum Chemistry","credits":3,"faculty":"Bhaskar Mondal","kind":"lec","room":"CL-1","campus":"S","slot":"D"},
  {"code":"CY-535","raw":"CY-535_NEW","name":"Introduction Organometallic Chemistry","credits":3,"faculty":"Narayan Sinha","kind":"lec","room":"CL-2","campus":"S","slot":"D"},
  {"code":"EE-504","raw":"EE-504_NEW","name":"Switch Mode Power Conversion","credits":3,"faculty":"Amit Kumar Singha","kind":"lec","room":"A17-1C","campus":"N","slot":"D"},
  {"code":"EE-531","raw":"EE-531_New","name":"Estimation and Detection Theory","credits":3,"faculty":"Siddharth Panwar","kind":"lec","room":"A17-1A","campus":"N","slot":"D"},
  {"code":"EE-615","raw":"EE-615_NEW","name":"Nano Electronics and Nano Microfabrication","credits":3,"faculty":"Satinder Kumar Sharma","kind":"lec","room":"A17-1B","campus":"N","slot":"D"},
  {"code":"HS-451","raw":"HS-451_NEW","name":"Modern Literature","credits":3,"faculty":"Vadakkan Neethi Alexander","kind":"lec","room":"A14-3A","campus":"N","slot":"D"},
  {"code":"HS-555","raw":"HS-555_NEW","name":"Infrastructural Development in Highland South Asia","credits":3,"faculty":"Nilamber Chhetri","kind":"lec","room":"A1-3","campus":"S","slot":"D"},
  {"code":"IK-502","raw":"IK-502_New","name":"Introduction to Bio-signals","credits":4,"faculty":"Arnav Vinayak Bhavsar","kind":"lec","room":"A17-1D","campus":"N","slot":"D"},
  {"code":"IK-536","raw":"IK-536_NEW","name":"Introduction to Vedanta Philosophy","credits":3,"faculty":"Krishna Gajendra Panda","kind":"lec","room":"A17-1E","campus":"N","slot":"D"},
  {"code":"MA-310","raw":"MA-310_New","name":"Matrix Computation & Lab","credits":4,"faculty":"Tanmay Kayal","kind":"lec","room":"A13-2C","campus":"N","slot":"D"},
  {"code":"MA-514","raw":"MA-514_NEW","name":"Computer Programming","credits":3,"faculty":"Rajendra Kumar Ray","kind":"lec","room":"A13-2D","campus":"N","slot":"D"},
  {"code":"ME-310","raw":"ME-310_New","name":"System Dynamics and Control","credits":3,"faculty":"Raj Kiran","kind":"lec","room":"A10-1A","campus":"N","slot":"D"},
  {"code":"MT-303","raw":"MT-303_New","name":"Computational Materials Science","credits":4,"faculty":"Dube Dheeraj Prakashchand","kind":"lec","room":"A10-1B","campus":"N","slot":"D"},
  {"code":"VL-404_New\nEE-512","raw":"VL-404_New\nEE-512","name":"CMOS Analog IC Design","credits":4,"faculty":"Hiteshbhai Shrimali","kind":"lec","room":"A17-2B","campus":"N","slot":"D"},
  {"code":"CS-685","raw":"CS-685_New","name":"NATURAL LANGUAGE PROCESSING","credits":3,"faculty":"Rohit Saluja","kind":"lec","room":"A5-3","campus":"S","slot":"D"},
  {"code":"PH-514","raw":"PH-514_NEW","name":"ELECTRONICS","credits":3,"faculty":"Suman Kalyan Pal","kind":"lec","room":"A5-4","campus":"S","slot":"D"},
  {"code":"BE-306","raw":"BE-306_NEW","name":"Genetic Engineering: Principles and Applications","credits":4,"faculty":"Prasad Kasturi","kind":"lec","room":"A10-2A","campus":"N","slot":"E"},
  {"code":"CE-203","raw":"CE-203_NEW","name":"Civil Engineering Materials","credits":3,"faculty":"Needhi Kotoky","kind":"lec","room":"A10-1A","campus":"N","slot":"E"},
  {"code":"CE-402","raw":"CE-402_NEW","name":"Geotechnical Engineering II","credits":3,"faculty":"Ashutosh Kumar","kind":"lec","room":"A10-1B","campus":"N","slot":"E"},
  {"code":"CE-501","raw":"CE-501_NEW","name":"Remote Sensing","credits":3,"faculty":"Dericks Praise Shukla","kind":"lec","room":"A13-2C","campus":"N","slot":"E"},
  {"code":"CS-510","raw":"CS-510_New","name":"Randomized Algorithms","credits":4,"faculty":"Prateek Vishnoi","kind":"lec","room":"CL-2","campus":"S","slot":"E"},
  {"code":"CY-522","raw":"CY-522_NEW","name":"Computational Chemistry","credits":3,"faculty":"Moupriya Das","kind":"lec","room":"CL-1","campus":"S","slot":"E"},
  {"code":"CY-561","raw":"CY-561_New","name":"Natural Products Synthesis","credits":3,"faculty":"Milan Pramanik","kind":"lec","room":"A5-1","campus":"S","slot":"E"},
  {"code":"DS-412","raw":"DS-412_NEW","name":"Matrix Computations for Data Science","credits":4,"faculty":"Kancharla Parimala","kind":"lec","room":"A17-2B","campus":"N","slot":"E"},
  {"code":"EE-303","raw":"EE-303_NEW","name":"Power Systems","credits":4,"faculty":"Nidhi Bisht","kind":"lec","room":"A17-1A","campus":"N","slot":"E"},
  {"code":"EE-311_NEW\nVL-201","raw":"EE-311_NEW\nVL-201_New","name":"Device Electronics For Integrated Circuits\nSemiconductor Devices for Integrated Circuits","credits":3,"faculty":"Robin Khosla","kind":"lec","room":"A17-1B","campus":"N","slot":"E"},
  {"code":"EE-511","raw":"EE-511_NEW","name":"Computer Vision","credits":4,"faculty":"Dinesh Singh","kind":"lec","room":"CL-3","campus":"S","slot":"E"},
  {"code":"EE-520","raw":"EE-520_NEW","name":"Microelectronics Devices and Modelling","credits":3,"faculty":"Abhishek Sharma","kind":"lec","room":"A17-1C","campus":"N","slot":"E"},
  {"code":"EE-550","raw":"EE-550_New","name":"Optimal Control and Estimation","credits":3,"faculty":"Kaushik Halder","kind":"lec","room":"A17-2E","campus":"N","slot":"E"},
  {"code":"EE-553","raw":"EE-553_NEW","name":"Foundations of Intelligent Communication Systems-I","credits":4,"faculty":"Adarsh Patel","kind":"lec","room":"A17-2C","campus":"N","slot":"E"},
  {"code":"EP-321","raw":"EP-321_New","name":"Foundations of Electrodynamics","credits":3,"faculty":"Pradyumna Kumar Pathak","kind":"lec","room":"A10-3B","campus":"N","slot":"E"},
  {"code":"HS-527","raw":"HS-527_NEW","name":"Indian Social Structure and Development","credits":3,"faculty":"Surya Prakash Upadhyay","kind":"lec","room":"A1-NKN","campus":"S","slot":"E"},
  {"code":"HS-611","raw":"HS-611_New","name":"Research Writing","credits":3,"faculty":"Rajeshwari Dutt","kind":"lec","room":"CL-4","campus":"S","slot":"E"},
  {"code":"MA-311","raw":"MA-311_New","name":"Mathematical Modelling","credits":3,"faculty":"Nitu Kumari","kind":"lec","room":"A13-2A","campus":"N","slot":"E"},
  {"code":"MA-515","raw":"MA-515_NEW","name":"Applied Mathematical Programming","credits":4,"faculty":"Preeti","kind":"lec","room":"A13-2D","campus":"N","slot":"E"},
  {"code":"ME-206","raw":"ME-206_New","name":"Mechanics of Solids","credits":3,"faculty":"Rajesh Ghosh","kind":"lec","room":"A13-1A","campus":"N","slot":"E"},
  {"code":"ME-309","raw":"ME-309_NEW","name":"Theory of Machines","credits":4,"faculty":"Deepak Sachan","kind":"lec","room":"A13-2B","campus":"N","slot":"E"},
  {"code":"ME-603","raw":"ME-603_NEW","name":"Advanced Fluid Mechanics","credits":3,"faculty":"PRADEEP Kumar","kind":"lec","room":"A10-2B","campus":"N","slot":"E"},
  {"code":"MT-503","raw":"MT-503_New","name":"Semiconductor materials and devices","credits":3,"faculty":"Ranbir Singh","kind":"lec","room":"A5-3","campus":"S","slot":"E"},
  {"code":"PH-513","raw":"PH-513_NEW","name":"Quantum Mechanics","credits":3,"faculty":"Amal Sarkar","kind":"lec","room":"A1-3","campus":"S","slot":"E"},
  {"code":"QT-301","raw":"QT-301_New","name":"Survey of Quantum Technologies and Applications","credits":3,"faculty":"Vaibhav Gupta","kind":"lec","room":"A10-2C","campus":"N","slot":"E"},
  {"code":"BE-308","raw":"BE-308_New","name":"Introduction to Biomanufacturing","credits":4,"faculty":"Lokeshkumar Pisaram Ramteke","kind":"lec","room":"A10-1A","campus":"N","slot":"F"},
  {"code":"CE-562","raw":"CE-562_New","name":"Numerical Methods for Engineering Computation","credits":3,"faculty":"Dhanya J","kind":"lec","room":"A13-2C","campus":"N","slot":"F"},
  {"code":"CS-313","raw":"CS-313_NEW","name":"Computer Networks","credits":4,"faculty":"Sreelakshmi P.M Sreelakshmi P.M","kind":"lec","room":"A13-1A","campus":"N","slot":"F"},
  {"code":"CS-511","raw":"CS-511_NEW","name":"Applied Probability","credits":2,"faculty":"Preti Kumari","kind":"lec","room":"CL-3","campus":"S","slot":"F"},
  {"code":"CY-555_1","raw":"CY-555_1_New","name":"Introduction to Polymer Science & Technology","credits":3,"faculty":"Garima Agrawal","kind":"lec","room":"A5-3","campus":"S","slot":"F"},
  {"code":"EE-231","raw":"EE-231_NEW","name":"Measurement and Instrumentation","credits":3,"faculty":"Venkata Karteek Yanumula","kind":"lec","room":"A17-1A","campus":"N","slot":"F"},
  {"code":"EE-524","raw":"EE-524_NEW","name":"Digital MOS LSI Circuits","credits":3,"faculty":"Rahul Shrestha","kind":"lec","room":"A17-1D","campus":"N","slot":"F"},
  {"code":"EE-527","raw":"EE-527_NEW","name":"Analysis and Design of Power Electronic Converters","credits":3,"faculty":"Venkata Ratnam Vakacharla","kind":"lec","room":"A17-1C","campus":"N","slot":"F"},
  {"code":"EE-597","raw":"EE-597_NEW","name":"Intellegent Control System","credits":3,"faculty":"Narendra Kumar Dhar","kind":"lec","room":"A17-1B","campus":"N","slot":"F"},
  {"code":"HS-560","raw":"HS-560_New","name":"Time Series Econometrics","credits":3,"faculty":"Masudul Hasan Adil","kind":"lec","room":"CL-4","campus":"S","slot":"F"},
  {"code":"IK-559","raw":"IK-559_NEW","name":"Three  Short Upanisads","credits":3,"faculty":"Krishna Gajendra Panda","kind":"lec","room":"A1-NKN","campus":"S","slot":"F"},
  {"code":"MA-563","raw":"MA-563_New","name":"Statistical Computation and Simulation","credits":4,"faculty":"Rishikesh Yadav","kind":"lec","room":"A13-2B","campus":"N","slot":"F"},
  {"code":"ME-213","raw":"ME-213_NEW","name":"Engineering Thermodynamics","credits":4,"faculty":"Shashwat Bhattacharya","kind":"lec","room":"A13-2A","campus":"N","slot":"F"},
  {"code":"ME-620","raw":"ME-620_New","name":"Modelling and Simulations","credits":3,"faculty":"Mohammad Talha","kind":"lec","room":"CL-2","campus":"S","slot":"F"},
  {"code":"MT-202","raw":"MT-202_New","name":"Applied Quantum Mechanics","credits":3,"faculty":"Sudhir Kumar Pandey","kind":"lec","room":"A10-3B","campus":"N","slot":"F"},
  {"code":"MT-502","raw":"MT-502_New","name":"Recycling and Circular Economy","credits":3,"faculty":"Neha Shukla","kind":"lec","room":"A5-1","campus":"S","slot":"F"},
  {"code":"MT-511","raw":"MT-511_New","name":"Sensor Materials and Technologies","credits":3,"faculty":"Jaspreet Kaur Randhawa","kind":"lec","room":"A1-3","campus":"S","slot":"F"},
  {"code":"VL-403","raw":"VL-403_New","name":"CMOS Digital IC Design","credits":4,"faculty":"Rahul Shrestha","kind":"lec","room":"A17-2B","campus":"N","slot":"F"},
  {"code":"AR-511","raw":"AR-511_NEW","name":"Autonomous Mobile Robots","credits":3,"faculty":"Radhe Shyam Sharma","kind":"lec","room":"A5-1","campus":"S","slot":"G"},
  {"code":"BE-201","raw":"BE-201_New","name":"Cell Biology","credits":4,"faculty":"Trayambak Basak","kind":"lec","room":"A10-1B","campus":"N","slot":"G"},
  {"code":"CE-512","raw":"CE-512_NEW","name":"Advanced Soil Mechanics","credits":3,"faculty":"Mousumi Mukherjee","kind":"lec","room":"A13-2B","campus":"N","slot":"G"},
  {"code":"CE-519","raw":"CE-519_New","name":"Chemistry of Natural Waters","credits":3,"faculty":"Harshad Vijay Kulkarni","kind":"lec","room":"A5-3","campus":"S","slot":"G"},
  {"code":"CY-560","raw":"CY-560_New","name":"Introduction to Supramolecular Chemistry","credits":3,"faculty":"Indu Bala","kind":"lec","room":"A5-4","campus":"S","slot":"G"},
  {"code":"DS-404","raw":"DS-404_New","name":"Information Security and Privacy","credits":3,"faculty":"Riya Tapwal","kind":"lec","room":"A13-1A","campus":"N","slot":"G"},
  {"code":"EE-212","raw":"EE-212_New","name":"Digital System Design","credits":4,"faculty":"Srinivasu Bodapati","kind":"lec","room":"A17-1A","campus":"N","slot":"G"},
  {"code":"EE-314","raw":"EE-314_NEW","name":"Digital Signal Processing","credits":4,"faculty":"Siddhartha Sarma","kind":"lec","room":"A17-1B","campus":"N","slot":"G"},
  {"code":"EE-509","raw":"EE-509_NEW","name":"Linear Dynamical Systems","credits":3,"faculty":"Tushar Jain","kind":"lec","room":"A17-2B","campus":"N","slot":"G"},
  {"code":"EE-641","raw":"EE-641_New","name":"Advanced Wireless Technologies","credits":3,"faculty":"Manne Pavan Kumar Reddy","kind":"lec","room":"A17-1C","campus":"N","slot":"G"},
  {"code":"HS-112","raw":"HS-112_New","name":"Japanese Language Class I","credits":3,"faculty":"Surya Prakash Upadhyay","kind":"lec","room":"A14-3A","campus":"N","slot":"G"},
  {"code":"HS-255","raw":"HS-255_New","name":"India since Independence","credits":3,"faculty":"Aparna Malaviya","kind":"lec","room":"A14-3C","campus":"N","slot":"G"},
  {"code":"MA-312","raw":"MA-312_New","name":"Design and Analysis of Algorithms","credits":4,"faculty":"Mirza Galib Anwarul Husain Baig","kind":"lec","room":"A13-2A","campus":"N","slot":"G"},
  {"code":"MA-526","raw":"MA-526_NEW","name":"An Introduction to Wavelets","credits":3,"faculty":"Qaiser Jahan","kind":"lec","room":"A13-2D","campus":"N","slot":"G"},
  {"code":"ME-636","raw":"ME-636_New","name":"Combustion Technology","credits":3,"faculty":"Atul Dhar","kind":"lec","room":"A1-NKN","campus":"S","slot":"G"},
  {"code":"MT-203","raw":"MT-203_NEW","name":"Materials Synthesis & Characterization","credits":4,"faculty":"Rik Rani Koner","kind":"lec","room":"A10-1A","campus":"N","slot":"G"},
  {"code":"MT-301","raw":"MT-301_New","name":"Phase Transformations","credits":3,"faculty":"Suntharavel Muthaiah V.M.","kind":"lec","room":"A10-3B","campus":"N","slot":"G"},
  {"code":"PH-301","raw":"PH-301_New","name":"Quantum Mechanics and Applications","credits":3,"faculty":"Hari Varma R","kind":"lec","room":"A10-3A","campus":"N","slot":"G"},
  {"code":"PH-508","raw":"PH-508_New","name":"Magnetism and Magnetic Materials","credits":3,"faculty":"Kaustav Mukherjee","kind":"lec","room":"A1-3","campus":"S","slot":"G"},
  {"code":"PH-528","raw":"PH-528_NEW","name":"Introduction to General Relativity","credits":3,"faculty":"Rahul Kumar Kothari","kind":"lec","room":"A10-2A","campus":"N","slot":"G"},
  {"code":"AR-522","raw":"AR-522_New","name":"Robot Vision","credits":3,"faculty":"Praful Tejerao Hambarde","kind":"lec","room":"A5-1","campus":"S","slot":"H"},
  {"code":"BE-309","raw":"BE-309_New","name":"Biosensing & Bioinstrumentation","credits":4,"faculty":"Sanjeev Nara","kind":"lec","room":"A10-3A","campus":"N","slot":"H"},
  {"code":"CE-451","raw":"CE-451_NEW","name":"Irrigation Engineering & Hydraulic Structures","credits":3,"faculty":"Ranjeet Kumar Jha","kind":"lec","room":"A5-3","campus":"S","slot":"H"},
  {"code":"CE-505","raw":"CE-505_NEW","name":"Engineering of Ground Modification","credits":3,"faculty":"Kala Venkata Uday","kind":"lec","room":"A13-2C","campus":"N","slot":"H"},
  {"code":"CS-214","raw":"CS-214_New","name":"Computer Organization","credits":4,"faculty":"Neeraj Sharma","kind":"lec","room":"A17-1B","campus":"N","slot":"H"},
  {"code":"CS-526","raw":"CS-526_New","name":"Mathematical Foundation of Cryptography","credits":3,"faculty":"Samar","kind":"lec","room":"A17-2C","campus":"N","slot":"H"},
  {"code":"CY-405","raw":"CY-405_New","name":"Introduction to structural chemistry","credits":3,"faculty":"Abhimanew Dhir","kind":"lec","room":"A10-1A","campus":"N","slot":"H"},
  {"code":"CY-545","raw":"CY-545_New","name":"Reagents in Organic Synthesis","credits":3,"faculty":"Abhishek Dewanji","kind":"lec","room":"A5-2","campus":"S","slot":"H"},
  {"code":"EE-260","raw":"EE-260_NEW","name":"Signals and Systems","credits":3,"faculty":"Satyajitsinh Ajitsinh Thakor","kind":"lec","room":"A17-1A","campus":"N","slot":"H"},
  {"code":"EE-557","raw":"EE-557_NEW","name":"Adaptive Control","credits":3,"faculty":"Akhilanand Pati Tiwari","kind":"lec","room":"A17-2E","campus":"N","slot":"H"},
  {"code":"EE-585","raw":"EE-585_New","name":"Theory, Modelling and Characterization of Photovoltaic Devices","credits":3,"faculty":"Kunal Ghosh","kind":"lec","room":"A17-2B","campus":"N","slot":"H"},
  {"code":"HS-344","raw":"HS-344_NEW","name":"Introduction to Sociology","credits":3,"faculty":"Aparna Malaviya","kind":"lec","room":"A13-2A","campus":"N","slot":"H"},
  {"code":"HS-539","raw":"HS-539_New","name":"Post War Germany - Politics, Society and Culture","credits":3,"faculty":"Neha Kaushik","kind":"lec","room":"A14-3A","campus":"N","slot":"H"},
  {"code":"IK-525","raw":"IK-525_New","name":"Advanced Vedanta Philosophy","credits":3,"faculty":"Krishna Gajendra Panda","kind":"lec","room":"CL-4","campus":"S","slot":"H"},
  {"code":"MA-561","raw":"MA-561_New","name":"Fluidics and Microfluidics","credits":4,"faculty":"Doyel Pandey","kind":"lec","room":"A13-2B","campus":"N","slot":"H"},
  {"code":"ME-530","raw":"ME-530_New","name":"Continuum Mechanics","credits":3,"faculty":"Gaurav Bhutani","kind":"lec","room":"CL-1","campus":"S","slot":"H"},
  {"code":"MT-505","raw":"MT-505_New","name":"Thin Film Technology","credits":3,"faculty":"Neha Thakur","kind":"lec","room":"SC-NKN","campus":"S","slot":"H"},
  {"code":"PH-613","raw":"PH-613_NEW","name":"Special Topics in Quantum Mechanics","credits":3,"faculty":"Nirmalya Kajuri","kind":"lec","room":"CL-2","campus":"S","slot":"H"},
  {"code":"VL-405","raw":"VL-405_New","name":"Design For Testability","credits":4,"faculty":"Shubhajit Roy Chowdhury","kind":"lec","room":"A17-1C","campus":"N","slot":"H"},
  {"code":"CE-303","raw":"CE-303_NEW","name":"Water Resources Engineering","credits":3,"faculty":"Aliva Nanda","kind":"lec","room":"A10-1B","campus":"N","slot":"H"},
  {"code":"HS-529","raw":"HS-529_NEW","name":"Natural Resource and Development","credits":3,"faculty":"Shyam Kumar Masakapalli","kind":"lec","room":"A5-4","campus":"S","slot":"H"},
  {"code":"BY-538","raw":"BY-538_New","name":"Biomedical Instrumentation and Diagnostic Technologies","credits":3,"faculty":"Akhilesh Babu Ganganboina","kind":"lec","room":"CL-3","campus":"S","slot":"H"},
  {"code":"BE-305","raw":"BE-305_NEW","name":"Bioethics and Regulatory Affairs","credits":1,"faculty":"Tulika Prakash Srivastava","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"CE-617","raw":"CE-617_New","name":"Mechanics of Composite Materials","credits":3,"faculty":"Rajneesh Sharma","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"GE-502","raw":"GE-502_NEW","name":"Consciousness and professional ethics","credits":3,"faculty":"Atul Dhar","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"GE-523","raw":"GE-523_NEW","name":"Startup Framework: Finance, Valuation, and Structure","credits":3,"faculty":"Satvasheel Ramesh Powar","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"HS-608","raw":"HS-608_NEW","name":"Modern Western Social Thought","credits":3,"faculty":"Manu V. Devadevan","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"IK-538","raw":"IK-538_NEW","name":"Basic Sanskrit Grammar and Semantics","credits":3,"faculty":"Arnav Vinayak Bhavsar","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"IK-551","raw":"IK-551_NEW","name":"Bhagavad-Gītā Part III","credits":3,"faculty":"Prof. Laxmidhar Behera","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"IK-552","raw":"IK-552_NEW","name":"Selected Topics in Rāmāyaṇa","credits":3,"faculty":"Amit Shukla","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"MA-510","raw":"MA-510_NEW","name":"Climate Change Analysis","credits":3,"faculty":"Sarita Azad","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"ME-451","raw":"ME-451_NEW","name":"Refrigeration and Air Conditioning","credits":3,"faculty":"Parmod Kumar","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"PH-601","raw":"PH-601_NEW","name":"Mesoscopic Physics and Quantum Transport","credits":3,"faculty":"Chadr Shekhar Yadav","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"PH-626","raw":"PH-626_NEW","name":"Elementary Theoretical Particle Physics","credits":3,"faculty":"Prabhakar Palni","kind":"free","room":"","campus":"","note":"free slot 1"},
  {"code":"BY-525","raw":"BY-525_NEW","name":"Seminar","credits":1,"faculty":"Lokeshkumar Pisaram Ramteke","kind":"free","room":"","campus":"","note":"free slot 2"},
  {"code":"IK-513","raw":"IK-513_NEW","name":"Music and Musopathy Foundation","credits":3,"faculty":"Arnav Vinayak Bhavsar","kind":"free","room":"","campus":"","note":"free slot 2"},
  {"code":"IK-523","raw":"IK-523_New","name":"Ancient Indian Mathematics","credits":3,"faculty":"Varun Dutt","kind":"free","room":"","campus":"","note":"free slot 2"},
  {"code":"MA-654","raw":"MA-654_NEW","name":"Financial Engineering","credits":3,"faculty":"Manoj Thakur","kind":"free","room":"","campus":"","note":"free slot 2"},
  {"code":"ME-511","raw":"ME-511_New","name":"Manufacturing of Composites","credits":3,"faculty":"Sunny Zafar","kind":"free","room":"","campus":"","note":"free slot 2"},
  {"code":"PH-603","raw":"PH-603_New","name":"Advanced Condensed Matter Physics","credits":3,"faculty":"Arti Kashyap","kind":"free","room":"","campus":"","note":"free slot 2"},
  {"code":"CE-558","raw":"CE-558_NEW","name":"Air Pollution and Its Mitigation","credits":3,"faculty":"Sayantan Sarkar","kind":"free","room":"","campus":"","note":"free slot 2"},
  {"code":"BY-600","raw":"BY-600_NEW","name":"Research Methodology","credits":1,"faculty":"Tulika Prakash Srivastava","kind":"free","room":"","campus":"","note":"free slot 3"},
  {"code":"HS-304","raw":"HS-304_NEW","name":"Organizational Management","credits":3,"faculty":"Surya Prakash Upadhyay","kind":"free","room":"","campus":"","note":"free slot 3"},
  {"code":"IK-524","raw":"IK-524_New","name":"Introduction to Indian Architecture","credits":3,"faculty":"Venkatesh Hanumant Rao Chembrolu","kind":"free","room":"","campus":"","note":"free slot 3"},
  {"code":"MA-571","raw":"MA-571_New","name":"Introduction to Approximation algorithms","credits":4,"faculty":"Vikash Tripathi","kind":"free","room":"","campus":"","note":"free slot 3"},
  {"code":"ME-523","raw":"ME-523_NEW","name":"Product Design","credits":3,"faculty":"Prateek Saxena","kind":"free","room":"","campus":"","note":"free slot 3"},
  {"code":"PH-579","raw":"PH-579_NEW","name":"Quantum Computation and Information","credits":3,"faculty":"Jaskaran Singh Nirankari","kind":"free","room":"","campus":"","note":"free slot 3"},
  {"code":"AR-521","raw":"AR-521_New","name":"Control of Robotic Systems","credits":3,"faculty":"Narendra Kumar Dhar","kind":"none","room":"","campus":""},
  {"code":"BE-399P_4Y","raw":"BE-399P_4Y_New","name":"SEMESTER INTERNSHIP","credits":9,"faculty":"Baskar Bakthavachalu","kind":"none","room":"","campus":""},
  {"code":"BE-498P_4","raw":"BE-498P_4_NEW","name":"Major Technical Project - 1","credits":4,"faculty":"Baskar Bakthavachalu","kind":"none","room":"","campus":""},
  {"code":"BS-498P_4","raw":"BS-498P_4_NEW","name":"Major Technical Project - 1","credits":4,"faculty":"Bhaskar Mondal","kind":"none","room":"","campus":""},
  {"code":"BY-698P","raw":"BY-698P_NEW","name":"Post Graduate Project - 1","credits":16,"faculty":"Lokeshkumar Pisaram Ramteke","kind":"none","room":"","campus":""},
  {"code":"CE-396P_4Y","raw":"CE-396P_4Y_New","name":"SEMESTER INTERNSHIP","credits":6,"faculty":"Vivek Gupta","kind":"none","room":"","campus":""},
  {"code":"CE-498P_4","raw":"CE-498P_4_NEW","name":"Major Technical Project - 1","credits":4,"faculty":"Vivek Gupta","kind":"none","room":"","campus":""},
  {"code":"CE-587P","raw":"CE-587P_NEW","name":"Industrial/Research Internship","credits":1,"faculty":"Dhanya J","kind":"none","room":"","campus":""},
  {"code":"CE-600","raw":"CE-600_NEW","name":"Research Methodology for Civil Engineering","credits":1,"faculty":"Kaustav Sarkar","kind":"none","room":"","campus":""},
  {"code":"CE-690P","raw":"CE-690P_New","name":"Post Graduate Project - 1","credits":14,"faculty":"Dhanya J","kind":"none","room":"","campus":""},
  {"code":"CS-213","raw":"CS-213_New","name":"Reverse Engineering","credits":1,"faculty":"Neeraj Sharma","kind":"none","room":"","campus":""},
  {"code":"CS-396P_4Y","raw":"CS-396P_4Y_New","name":"SEMESTER INTERNSHIP","credits":6,"faculty":"Varunkumar Jayapaul","kind":"none","room":"","campus":""},
  {"code":"CS-399P_4Y","raw":"CS-399P_4Y_New","name":"SEMESTER INTERNSHIP","credits":9,"faculty":"Varunkumar Jayapaul","kind":"none","room":"","campus":""},
  {"code":"CS-498P_4","raw":"CS-498P_4_NEW","name":"Major Technical Project - 1","credits":4,"faculty":"Varunkumar Jayapaul","kind":"none","room":"","campus":""},
  {"code":"CS-512","raw":"CS-512_NEW","name":"Matrix Theory","credits":2,"faculty":"Preti Kumari","kind":"none","room":"","campus":""},
  {"code":"CS-528","raw":"CS-528_new","name":"Unconditional Lower Bounds for Algorithms and Data Structures","credits":3,"faculty":"Gaurav Sood","kind":"none","room":"","campus":""},
  {"code":"CS-621P","raw":"CS-621P_NEW","name":"Post Graduate Project - 1","credits":12,"faculty":"Preti Kumari","kind":"none","room":"","campus":""},
  {"code":"CY-563P","raw":"CY-563P_New","name":"Post Graduate Project - 1","credits":5,"faculty":"Abhishek Dewanji","kind":"none","room":"","campus":""},
  {"code":"DP-403P","raw":"DP-403P_New","name":"Research Literature Presentation I","credits":1,"faculty":"Garima Agrawal","kind":"none","room":"","campus":""},
  {"code":"DP-551P","raw":"DP-551P_New","name":"Undergraduate Research Project I","credits":6,"faculty":"Indu Bala","kind":"none","room":"","campus":""},
  {"code":"DS-396P_4Y","raw":"DS-396P_4Y_New","name":"SEMESTER INTERNSHIP","credits":6,"faculty":"Dinesh Singh","kind":"none","room":"","campus":""},
  {"code":"DS-399P_4Y","raw":"DS-399P_4Y_New","name":"SEMESTER INTERNSHIP","credits":9,"faculty":"Dinesh Singh","kind":"none","room":"","campus":""},
  {"code":"DS-498P_4","raw":"DS-498P_4_NEW","name":"Major Technical Project - 1","credits":4,"faculty":"Dinesh Singh","kind":"none","room":"","campus":""},
  {"code":"EE-399P_4Y","raw":"EE-399P_4Y_New","name":"SEMESTER INTERNSHIP","credits":9,"faculty":"Moumita Das","kind":"none","room":"","campus":""},
  {"code":"EE-498P_4","raw":"EE-498P_4_NEW","name":"Major Technical Project - 1","credits":4,"faculty":"Moumita Das","kind":"none","room":"","campus":""},
  {"code":"EE-624P","raw":"EE-624P_NEW","name":"Post Graduate Project - 1","credits":15,"faculty":"Himanshu Misra","kind":"none","room":"","campus":""},
  {"code":"EE-650P","raw":"EE-650P_New","name":"Post Graduate Project - 1","credits":17,"faculty":"Abhishek Sharma","kind":"none","room":"","campus":""},
  {"code":"EE-651P","raw":"EE-651P_New","name":"Post Graduate Project - 2","credits":17,"faculty":"Gaurav Sood","kind":"none","room":"","campus":""},
  {"code":"EP-498P_4","raw":"EP-498P_4_NEW","name":"Major Technical Project - 1","credits":4,"faculty":"Nirmalya Kajuri","kind":"none","room":"","campus":""},
  {"code":"GE-399P_4Y","raw":"GE-399P_4Y_New","name":"SEMESTER INTERNSHIP","credits":9,"faculty":"Gajendra Singh","kind":"none","room":"","campus":""},
  {"code":"GE-498P_4","raw":"GE-498P_4_NEW","name":"Major Technical Project - 1","credits":4,"faculty":"Gajendra Singh","kind":"none","room":"","campus":""},
  {"code":"HS-213","raw":"HS-213_New","name":"Japanese Language Class II","credits":3,"faculty":"Surya Prakash Upadhyay","kind":"none","room":"","campus":""},
  {"code":"HS-310","raw":"HS-310_New","name":"Japanese Language Class III","credits":3,"faculty":"Surya Prakash Upadhyay","kind":"none","room":"","campus":""},
  {"code":"HS-552P","raw":"HS-552P_New","name":"Development Studies Practicum 2","credits":4,"faculty":"Neha Kaushik","kind":"none","room":"","campus":""},
  {"code":"HS-553P","raw":"HS-553P_New","name":"Field Study","credits":4,"faculty":"Neha Kaushik","kind":"none","room":"","campus":""},
  {"code":"HS-600","raw":"HS-600_New","name":"Research Methodology","credits":1,"faculty":"Suman","kind":"none","room":"","campus":""},
  {"code":"IK-522","raw":"IK-522_New","name":"Ancient Indian Chemistry and Metallurgy","credits":3,"faculty":"Neha Thakur","kind":"none","room":"","campus":""},
  {"code":"IK-526","raw":"IK-526_New","name":"Kalā and Nāṭya Śāstra","credits":3,"faculty":"Archi Banerjee","kind":"none","room":"","campus":""},
  {"code":"IK-530","raw":"IK-530_NEW","name":"Bhagavad-Gītā Part I","credits":3,"faculty":"Pushpendra Singh","kind":"none","room":"","campus":""},
  {"code":"IK-543","raw":"IK-543_New","name":"Practicum in Vedic Chants","credits":2,"faculty":"Krishna Gajendra Panda","kind":"none","room":"","campus":""},
  {"code":"MA-211","raw":"MA-211_NEW","name":"Ordinary Differential Equations","credits":4,"faculty":"Syed Abbas","kind":"none","room":"","campus":""},
  {"code":"MA-581P_2","raw":"MA-581P_2_New","name":"Post Graduate Project - 1","credits":6,"faculty":"Rajendra Kumar Ray","kind":"none","room":"","campus":""},
  {"code":"MA-600","raw":"MA-600_New","name":"Research Methodology","credits":1,"faculty":"Rajendra Kumar Ray","kind":"none","room":"","campus":""},
  {"code":"MB-202","raw":"MB-202_NEW","name":"Microeconomics","credits":3,"faculty":"Saumya Dixit","kind":"none","room":"","campus":""},
  {"code":"MB-302","raw":"MB-302_New","name":"Business Law","credits":3,"faculty":"Ridhi Arora","kind":"none","room":"","campus":""},
  {"code":"MB-303","raw":"MB-303_New","name":"Financial Accounting","credits":3,"faculty":"Puran Singh","kind":"none","room":"","campus":""},
  {"code":"MB-304","raw":"MB-304_New","name":"Ethics and Values","credits":3,"faculty":"Ridhi Arora","kind":"none","room":"","campus":""},
  {"code":"MB-305","raw":"MB-305_New","name":"Business Communication","credits":3,"faculty":"Aniruddha Jena","kind":"none","room":"","campus":""},
  {"code":"MB-392","raw":"MB-392_New","name":"Management workshop IV","credits":1,"faculty":"Dechen Angmo","kind":"none","room":"","campus":""},
  {"code":"MB-401","raw":"MB-401_New","name":"Mathematics for Business Management","credits":3,"faculty":"Anjan Kumar Swain","kind":"none","room":"","campus":""},
  {"code":"MB-402","raw":"MB-402_New","name":"Operations Research","credits":3,"faculty":"Puran Singh","kind":"none","room":"","campus":""},
  {"code":"MB-403","raw":"MB-403_New","name":"Foreign Language 1","credits":3,"faculty":"Aniruddha Jena","kind":"none","room":"","campus":""},
  {"code":"MB-404","raw":"MB-404_New","name":"Business Research Methods","credits":3,"faculty":"Ashish Bollimbala","kind":"none","room":"","campus":""},
  {"code":"MB-405","raw":"MB-405_New","name":"Database for Managers","credits":3,"faculty":"Puran Singh","kind":"none","room":"","campus":""},
  {"code":"MB-409","raw":"MB-409_New","name":"Sales and Distribution Management","credits":3,"faculty":"Ashish Bollimbala","kind":"none","room":"","campus":""},
  {"code":"MB-511","raw":"MB-511_NEW","name":"Python Programming","credits":2,"faculty":"Manoj Thakur","kind":"none","room":"","campus":""},
  {"code":"MB-519","raw":"MB-519_NEW","name":"Creative Thinking, Problem Solving and Decision Making","credits":2,"faculty":"Ashish Bollimbala","kind":"none","room":"","campus":""},
  {"code":"MB-525","raw":"MB-525_New","name":"Qualitative Research","credits":2,"faculty":"Ashish Bollimbala","kind":"none","room":"","campus":""},
  {"code":"MB-528","raw":"MB-528_New","name":"Human Resource Management","credits":2,"faculty":"Ridhi Arora","kind":"none","room":"","campus":""},
  {"code":"MB-530","raw":"MB-530_NEW","name":"Neural Networks fundaments for Business","credits":2,"faculty":"Ashish Bollimbala","kind":"none","room":"","campus":""},
  {"code":"MB-532","raw":"MB-532_NEW","name":"Digital Business Strategy, Models and Transformations","credits":2,"faculty":"Ridhi Arora","kind":"none","room":"","campus":""},
  {"code":"MB-533","raw":"MB-533_NEW","name":"Entrepreneurship","credits":2,"faculty":"Puran Singh","kind":"none","room":"","campus":""},
  {"code":"MB-534","raw":"MB-534_NEW","name":"Management Project -1","credits":4,"faculty":"Saumya Dixit","kind":"none","room":"","campus":""},
  {"code":"MB-537","raw":"MB-537_New","name":"Business and Data Leadership","credits":2,"faculty":"Saumya Dixit","kind":"none","room":"","campus":""},
  {"code":"MB-538","raw":"MB-538_New","name":"Management Insights from Indian Knowledge System","credits":2,"faculty":"Dechen Angmo","kind":"none","room":"","campus":""},
  {"code":"MB-570","raw":"MB-570_NEW","name":"Product Management","credits":2,"faculty":"Saumya Dixit","kind":"none","room":"","campus":""},
  {"code":"MB-584","raw":"MB-584_NEW","name":"Supply Chain Management","credits":2,"faculty":"Saumya Dixit","kind":"none","room":"","campus":""},
  {"code":"MB-592","raw":"MB-592_New","name":"Management Science in Practice","credits":2,"faculty":"Ridhi Arora","kind":"none","room":"","campus":""},
  {"code":"MB-600","raw":"MB-600_NEW","name":"Research Methodology","credits":1,"faculty":"Saumya Dixit","kind":"none","room":"","campus":""},
  {"code":"MC-396P_4Y","raw":"MC-396P_4Y_New","name":"SEMESTER INTERNSHIP","credits":6,"faculty":"Muslim","kind":"none","room":"","campus":""},
  {"code":"MC-399P_4Y","raw":"MC-399P_4Y_New","name":"SEMESTER INTERNSHIP","credits":9,"faculty":"Muslim","kind":"none","room":"","campus":""},
  {"code":"MC-498P_4","raw":"MC-498P_4_New","name":"Major Technical Project - 1","credits":4,"faculty":"Muslim","kind":"none","room":"","campus":""},
  {"code":"ME-399P_4Y","raw":"ME-399P_4Y_New","name":"SEMESTER INTERNSHIP","credits":9,"faculty":"Deepak Sachan","kind":"none","room":"","campus":""},
  {"code":"ME-498P_4","raw":"ME-498P_4_NEW","name":"Major Technical Project - 1","credits":4,"faculty":"Deepak Sachan","kind":"none","room":"","campus":""},
  {"code":"ME-595","raw":"ME-595_New","name":"Experiential Learning in Composite Design, Manufacturing, Testing and Recycling","credits":3,"faculty":"Himanshu Pathak","kind":"none","room":"","campus":""},
  {"code":"MS-498P_4","raw":"MS-498P_4_NEW","name":"Major Technical Project - 1","credits":4,"faculty":"Rahul Vaish","kind":"none","room":"","campus":""},
  {"code":"MV-399P_4Y","raw":"MV-399P_4Y_New","name":"SEMESTER INTERNSHIP","credits":9,"faculty":"Robin Khosla","kind":"none","room":"","campus":""},
  {"code":"MV-498P_4","raw":"MV-498P_4_NEW","name":"Major Technical Project - 1","credits":4,"faculty":"Robin Khosla","kind":"none","room":"","campus":""},
  {"code":"PH-518P","raw":"PH-518P_NEW","name":"Post Graduate Project - 1","credits":3,"faculty":"Amal Sarkar","kind":"none","room":"","campus":""},
  {"code":"PH-600","raw":"PH-600_NEW","name":"Research Methodology","credits":1,"faculty":"Suman Kalyan Pal","kind":"none","room":"","campus":""},
  {"code":"PH-614","raw":"PH-614_NEW","name":"Seminar and Report","credits":2,"faculty":"Prasanth P. Jose","kind":"none","room":"","campus":""},
  {"code":"PH-615P","raw":"PH-615P_NEW","name":"Mini-thesis I","credits":3,"faculty":"Amal Sarkar","kind":"none","room":"","campus":""},
  {"code":"SC-600","raw":"SC-600_NEW","name":"Research Methodology","credits":1,"faculty":"Srikanth Sugavanam","kind":"none","room":"","campus":""},
  {"code":"SP-501","raw":"SP-501_New","name":"Startup Practicum-I","credits":4,"faculty":"Gajendra Singh","kind":"none","room":"","campus":""},
  {"code":"ME-515","raw":"ME-515_NEW","name":"Carbon Materials and Technology","credits":3,"faculty":"Swati Sharma","kind":"none","room":"","campus":""},
  {"code":"SP-503","raw":"SP-503_New","name":"Startup Practicum-III","credits":10,"faculty":"Gajendra Singh","kind":"none","room":"","campus":""},
  {"code":"ME-601","raw":"ME-601_NEW","name":"Advanced Finite Element Methods","credits":3,"faculty":"Rajeev Kumar","kind":"none","room":"","campus":""},
  {"code":"BY-533P","raw":"BY-533P_NEW","name":"Advanced Cell and Molecular Biology Lab","credits":1,"faculty":"Amit Prasad","kind":"lab","room":"","campus":"","labs":["L1"]},
  {"code":"CE-203P","raw":"CE-203P_New","name":"Building Materials Lab","credits":1,"faculty":"Needhi Kotoky","kind":"lab","room":"","campus":"","labs":["L1"]},
  {"code":"CY-533P","raw":"CY-533P_NEW","name":"Inorganic Chemistry Laboratory","credits":3,"faculty":"Subrata Ghosh","kind":"lab","room":"","campus":"","labs":["L1","L2"]},
  {"code":"EE-527P","raw":"EE-527P_NEW","name":"Practicum on Analysis and Design of Power Electronic Converters","credits":2,"faculty":"Venkata Ratnam Vakacharla","kind":"lab","room":"","campus":"","labs":["L1"]},
  {"code":"ME-303P","raw":"ME-303P_NEW","name":"Heat Transfer Lab","credits":1,"faculty":"Parmod Kumar","kind":"lab","room":"","campus":"","labs":["L1"]},
  {"code":"QS-501P","raw":"QS-501P_NEW","name":"Experiments in Quantum Optics","credits":3,"faculty":"Amit Dattatraya Lad","kind":"lab","room":"","campus":"","labs":["L1"]},
  {"code":"BY-534P","raw":"BY-534P_NEW","name":"Cellular Bioprocess Technology Lab","credits":1,"faculty":"Lokeshkumar Pisaram Ramteke","kind":"lab","room":"","campus":"","labs":["L2"]},
  {"code":"CE-524P","raw":"CE-524P_NEW","name":"Computational Hydroclimatology Lab","credits":1,"faculty":"Vivek Gupta","kind":"lab","room":"","campus":"","labs":["L2"]},
  {"code":"EE-508P","raw":"EE-508P_NEW","name":"Practicum on Electric Drives","credits":2,"faculty":"Himanshu Misra","kind":"lab","room":"","campus":"","labs":["L2"]},
  {"code":"EE-519P","raw":"EE-519P_NEW","name":"CMOS Digital IC design Practicum","credits":2,"faculty":"Rahul Shrestha","kind":"lab","room":"","campus":"","labs":["L2"]},
  {"code":"ME-311P","raw":"ME-311P_New","name":"Design Lab - 1","credits":1,"faculty":"Raj Kiran","kind":"lab","room":"","campus":"","labs":["L2"]},
  {"code":"PH-525P","raw":"PH-525P_NEW","name":"Electronics Laboratory Practicum","credits":3,"faculty":"Bindu Radhamany","kind":"lab","room":"","campus":"","labs":["L2"]},
  {"code":"CE-353P","raw":"CE-353P_NEW","name":"Civil Engineering Drawing","credits":1,"faculty":"Shivang Shekhar","kind":"lab","room":"","campus":"","labs":["L3"]},
  {"code":"CE-556P","raw":"CE-556P_NEW","name":"Structural Engineering Laboratory","credits":2,"faculty":"Shashank Pathak","kind":"lab","room":"","campus":"","labs":["L3"]},
  {"code":"EE-261P","raw":"EE-261P_NEW","name":"Electrical Systems Around Us Lab","credits":2,"faculty":"Moumita Das","kind":"lab","room":"","campus":"","labs":["L3"]},
  {"code":"EP-402P","raw":"EP-402P_NEW","name":"Engineering Physics Practicum","credits":4,"faculty":"Ajay Soni","kind":"lab","room":"","campus":"","labs":["L3"]},
  {"code":"MA-514P","raw":"MA-514P_NEW","name":"Computer Programming Lab","credits":2,"faculty":"Rajendra Kumar Ray","kind":"lab","room":"","campus":"","labs":["L3"]},
  {"code":"CE-310P","raw":"CE-310P_New","name":"Strength of Materials and Structures Lab","credits":1,"faculty":"Subhamoy Sen","kind":"lab","room":"","campus":"","labs":["L4"]},
  {"code":"CE-352P","raw":"CE-352P_NEW","name":"Transportation Engineering Laboratory","credits":1,"faculty":"Anshu Bamney","kind":"lab","room":"","campus":"","labs":["L4"]},
  {"code":"CS-515","raw":"CS-515_NEW","name":"Advanced Computer Science Practicum","credits":3,"faculty":"Riya Tapwal","kind":"lab","room":"","campus":"","labs":["L4"]},
  {"code":"CY-201P","raw":"CY-201P_NEW","name":"Physical Chemistry Laboratory","credits":2,"faculty":"Subrata Ghosh","kind":"lab","room":"","campus":"","labs":["L4"]},
  {"code":"CY-512P","raw":"CY-512P_NEW","name":"Physical Chemistry Laboratory","credits":3,"faculty":"Chayan Kanti Nandi","kind":"lab","room":"","campus":"","labs":["L4"]}
];

export const IC_COURSES = [{"code":"IC-112","name":"Calculus","credits":2,"variants":[{"room":"A18-1","batch":1,"slot":"C"},{"room":"A18-2","batch":2,"slot":"D"}],"alts":[],"campus":"N","remark":"IC Compulsory","intendedFor":"Compulsory for all UG 1st Year (including IMBA)"},{"code":"IC-114","name":"Linear Algebra","credits":2,"variants":[{"room":"A18-2","batch":2,"slot":"C"},{"room":"A18-1","batch":1,"slot":"D"}],"alts":[],"campus":"N","remark":"IC Compulsory","intendedFor":"Compulsory for all UG 1st Year (including IMBA)"},{"code":"IC-131","name":"Applied Chemistry for Engineers","credits":3,"variants":[{"room":"A11-1A","slot":"A"}],"alts":[],"campus":"N","remark":"IC Basket","intendedFor":"Compulsory for 1st year UG Chemical Science and Material Sciences"},{"code":"IC-136","name":"Understanding Biotechnology and its Applications","credits":3,"variants":[{"room":"A18-1","slot":"A"}],"alts":[],"campus":"N","remark":"IC Basket","intendedFor":"Compulsory for 1st year UG Bio-Engineering and Mathematics-Computing"},{"code":"IC-230","name":"Environmental Science","credits":3,"variants":[{"room":"A18-2","slot":"A"}],"alts":[],"campus":"N","remark":"IC Basket","intendedFor":"Compulsory for 1st year UG Civil, Quantum, Engg Physics, Agriculture"},{"code":"CED","name":"Introduction to Chemical Engineering","credits":3,"variants":[{"room":"A17-2C","slot":"A"}],"alts":[],"campus":"N","remark":"IC Basket","intendedFor":"Compulsory for 1st year UG Chemical Engineering"},{"code":"IC-140","name":"Graphics for Design","credits":4,"variants":[{"room":"A18-1","batch":3,"slot":"B"},{"room":"A18-2","batch":4,"slot":"B"}],"alts":[],"campus":"N","remark":"","intendedFor":"Compulsory for all UG 1st Year (excluding IMBA)"},{"code":"IC-152","name":"Introduction to Python and Data Science","credits":4,"variants":[{"room":"A18-1","batch":1,"slot":"E"},{"room":"A18-2","batch":2,"slot":"E"}],"alts":[],"campus":"N","remark":"Lab slot L1-L4","intendedFor":"Compulsory for all UG 1st Year (including IMBA)"},{"code":"IC-181","name":"Introduction to Conciousness and Holistic Wellbeing","credits":3,"variants":[{"room":"A18-2","slot":"F"}],"alts":[],"campus":"N","remark":"Any one course from these two based on choice","intendedFor":"Applicabe to all UG 1st Year (including IMBA)"},{"code":"IC-182","name":"History of Science and Technology","credits":3,"variants":[{"room":"A18-1","slot":"F"}],"alts":[],"campus":"N","remark":"","intendedFor":"Applicabe to all UG 1st Year (including IMBA)"},{"code":"HS-108-(1)","name":"HSS (Language)","credits":3,"variants":[{"room":"A11-1A","slot":"G"}],"alts":[{"code":"HS-108-(2)","room":"A18-1"},{"code":"HS-112","room":"A18-2"},{"code":"HS-342","room":"A11-1B"},{"code":"IK-101","room":"A17-2A"}],"campus":"N","remark":"HSS Compulsory","intendedFor":"Applicabe to all UG 1st Year (including IMBA)"},{"code":"IC-240","name":"Mechanics of Rigid Bodies","credits":3,"variants":[{"room":"A13-3A","useNonIC":true,"slot":"B"}],"alts":[],"campus":"N","remark":"","intendedFor":"2nd Year UG"},{"code":"IC-241","name":"Materials Science for Engineers","credits":3,"variants":[{"room":"A13-3A","useNonIC":true,"slot":"G"}],"alts":[],"campus":"N","remark":"","intendedFor":"2nd Year UG"},{"code":"IC-272","name":"Machine Learning","credits":3,"variants":[{"room":"Auditorium","useNonIC":true,"slot":"D"}],"alts":[],"campus":"N","remark":"","intendedFor":"2nd Year UG"}];

/* Non-IC PC lab allocations with explicit day/time (sheet 3). */
export const PC_LABS = [{"code":"CE-562","name":"Numerical Methods for Engineering Computation","days":[1],"s":"14:00","e":"17:00","faculty":"Dhanya","room":"A18 PC Lab"},{"code":"CE-353P","name":"Civil Engineering Drawing","days":[3],"s":"14:00","e":"17:00","faculty":"Shivang Shekhar","room":"A18 PC Lab"},{"code":"CS-312","name":"Operating systems","days":[5],"s":"14:00","e":"16:00","faculty":"Padmanabhan Rajan","room":"A11 PC Lab"},{"code":"MA-312","name":"Design and Analysis of Algorithms","days":[5],"s":"14:00","e":"17:00","faculty":"Mirza Galib Anwarul Husain Baig","room":"A10 PC Lab"},{"code":"IC-272","name":"Machine Learning","days":[2,3,4],"s":"17:30","e":"20:30","faculty":"Indu Joshi","room":"A10 PC Lab / A11 PC Lab / A18-PC Lab"}];

/* Branch → IC lecture batch (1|2), graphics batch (3|4), lab groups. */
export const BATCH_MAP = {"computerscienceandengineering":{"label":"Computer Science and Engineering","aliases":["Computer Science","Computer Science and Engineering"],"lec":1,"gfx":3,"lab1":"G3","lab3":"H1"},"electricalengineering":{"label":"Electrical Engineering","aliases":["Electrical Engg","Electrical Engineering"],"lec":1,"gfx":3,"lab1":"G1","lab3":"H2"},"imba":{"label":"iMBA","aliases":["iMBA","IMBA"],"lec":1,"lab1":"G4"},"mechanicalengineering":{"label":"Mechanical Engineering","aliases":["Mech Engg","Mechanical Engg","Mechanical Engineering"],"lec":1,"gfx":3,"lab1":"G4","lab3":"H3"},"bioengineering":{"label":"Bio Engineering","aliases":["Bio Engg","Bio Engineering","BioEngineering"],"lec":1,"gfx":3,"lab1":"G1","lab3":"H4"},"engineeringphysics":{"label":"Engineering Physics","aliases":["Engg Physics","Engineering Physics"],"lec":1,"gfx":3,"lab1":"G2","lab3":"H4"},"datascienceai":{"label":"Data Science & AI","aliases":["Data Science & AI"],"lec":2,"gfx":4,"lab1":"G2","lab3":"H1"},"mathematicscomputing":{"label":"Mathematics & Computing","aliases":["Mathematics & Computing"],"lec":2,"gfx":4,"lab1":"G3","lab3":"H3"},"civilengineering":{"label":"Civil Engineering","aliases":["Civil Engg","Civil Engineering"],"lec":2,"gfx":4,"lab1":"G1","lab3":"H2"},"generalengineering":{"label":"General Engineering","aliases":["General Engg","General Engineering"],"lec":2,"gfx":4,"lab1":"G2","lab3":"H3"},"materialsscienceandengineering":{"label":"Materials Science and Engineering","aliases":["Materials Science","Materials Science and Engineering"],"lec":2,"gfx":4,"lab1":"G3","lab3":"H4"},"microelectronicsvlsi":{"label":"Microelectronics & VLSI","aliases":["Microelectonics & VLSI","Microelectronics & VLSI"],"lec":2,"gfx":4,"lab1":"G3","lab3":"H4"},"quantumscience":{"label":"Quantum Science","aliases":["Quantum Science"],"lec":2,"gfx":4,"lab1":"G1"},"bschemicalsciences":{"label":"BS Chemical Sciences","aliases":["BS Chemical","BS Chemical Sciences"],"lec":2,"gfx":4,"lab1":"G2","lab3":"H2"},"agriculturalengineering":{"label":"Agricultural Engineering","aliases":["Agricultural Engg","Agricultural Engineering"],"lec":2,"gfx":4,"lab1":"G4"},"chemicalengineering":{"label":"Chemical Engineering","aliases":["Chemical Engg"],"lec":2,"gfx":3,"lab1":"G2"}};

export const DEPARTMENTS = [{"key":"BS","label":"Basic Sciences","prefixes":["BS"]},{"key":"BE","label":"Bioengineering","prefixes":["BE"]},{"key":"BY","label":"Biosciences & Bioengineering","prefixes":["BY"]},{"key":"CED","label":"Chemical Engineering","prefixes":["CED"]},{"key":"CY","label":"Chemical Sciences","prefixes":["CY"]},{"key":"CE","label":"Civil & Environmental Engineering","prefixes":["CE"]},{"key":"CS","label":"Computer Science & Engineering","prefixes":["CS"]},{"key":"DS","label":"Data Science & AI","prefixes":["DS"]},{"key":"DP","label":"Design & Practicum","prefixes":["DP"]},{"key":"EE","label":"Electrical Engineering","prefixes":["EE"]},{"key":"EP","label":"Engineering Physics","prefixes":["EP"]},{"key":"GE","label":"General Engineering","prefixes":["GE"]},{"key":"HS","label":"Humanities & Social Sciences","prefixes":["HS"]},{"key":"IK","label":"Indian Knowledge System","prefixes":["IK"]},{"key":"IC","label":"Institute Core","prefixes":["IC"]},{"key":"MB","label":"Management (MBA / iMBA)","prefixes":["MB"]},{"key":"MS","label":"Materials Science & Engineering","prefixes":["MS","MT"]},{"key":"MA","label":"Mathematics","prefixes":["MA"]},{"key":"MC","label":"Mathematics & Computing","prefixes":["MC"]},{"key":"ME","label":"Mechanical Engineering","prefixes":["ME"]},{"key":"MV","label":"Microelectronics & VLSI","prefixes":["MV","VL"]},{"key":"PH","label":"Physics","prefixes":["PH"]},{"key":"QS","label":"Quantum Science","prefixes":["QS"]},{"key":"QT","label":"Quantum Technology","prefixes":["QT"]},{"key":"AR","label":"Robotics & Automation","prefixes":["AR"]},{"key":"SC","label":"Sciences","prefixes":["SC"]},{"key":"SP","label":"Startup & Entrepreneurship","prefixes":["SP"]}];

/* ─────────────────────────── helpers ─────────────────────────── */

export const DAY_NAMES = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const DAY_FULL = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const codeIndex = new Map();
for (const c of COURSES) codeIndex.set(c.code.toUpperCase(), c);
for (const c of IC_COURSES) if (!codeIndex.has(c.code.toUpperCase())) codeIndex.set(c.code.toUpperCase(), c);

export function findCourse(code) {
  return codeIndex.get(String(code || "").toUpperCase()) || null;
}

export function toMin(t) {
  const [h, m] = String(t || "0:0").split(":").map(Number);
  return h * 60 + (m || 0);
}

export function fromMin(m) {
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}

/** Campus of a room string, when the sheet left the Campus cell blank. */
export function campusOfRoom(room) {
  if (!room) return "";
  if (/^(A1-|A5-|CL-)/i.test(room)) return "S";
  if (/^(A9|A1[0-8]|Audit)/i.test(room)) return "N";
  return "";
}

export const CAMPUS_LABEL = { N: "North Campus", S: "South Campus", "": "Campus TBD" };

/**
 * Resolve a course + the student's choices into concrete weekly meetings.
 *
 * opts: { fourth, room, batch, gfxBatch, labGroup, manual }
 *   fourth   — include the optional 4th lecture
 *   room     — student's room override
 *   manual   — { day, start, end } for FREE/NO-SLOT courses
 * → [{ day, start, end, room, campus, optional, kind }]
 */
export function meetingsFor(course, opts = {}) {
  if (!course) return [];
  const out = [];
  const room = opts.room || course.room || "";
  const campus = course.campus || campusOfRoom(room);

  // A student-edited schedule replaces the official one outright. Rooms and
  // times in the sheet are provisional this term, so if a student has been
  // told something different, their version is the one they should see.
  if (opts.meetings && opts.meetings.length) {
    return opts.meetings.map(m => {
      const r = m.room || room;
      return {
        day: +m.day, start: m.start, end: m.end,
        room: r, campus: campusOfRoom(r) || campus,
        optional: false, kind: m.kind || course.kind || "lec",
        edited: true,
      };
    });
  }
  const push = (m, extra = {}) => out.push({
    day: m.d, start: m.s, end: m.e,
    room: extra.room || room, campus: extra.campus || campus,
    optional: !!m.optional, kind: extra.kind || course.kind || "lec",
  });

  // Institute Core courses carry batch variants.
  if (course.variants) {
    for (const v of course.variants) {
      if (v.batch && opts.batch && v.batch !== opts.batch && v.batch <= 2) continue;
      if (v.batch && opts.gfxBatch && v.batch !== opts.gfxBatch && v.batch >= 3) continue;
      const grid = v.useNonIC ? SLOT_GRID : IC_SLOT_GRID;
      for (const m of (grid[v.slot] || [])) {
        if (m.optional && !opts.fourth) continue;
        push(m, { room: opts.room || v.room || room, campus });
      }
    }
    if (opts.labGroup && IC_LAB_GROUPS[opts.labGroup] && /IC-152|IC-222P/i.test(course.code)) {
      const g = IC_LAB_GROUPS[opts.labGroup];
      out.push({ day: g.d, start: g.s, end: g.e, room: g.room, campus: "N", optional: false, kind: "lab" });
    }
    return out;
  }

  if (course.kind === "lec" && course.slot) {
    for (const m of (SLOT_GRID[course.slot] || [])) {
      if (m.optional && !opts.fourth) continue;
      push(m);
    }
  }

  if (course.kind === "lab" && course.labs) {
    for (const l of course.labs) {
      const m = LAB_SLOT_GRID[l];
      if (m) push(m, { kind: "lab" });
    }
  }

  // FREE SLOT / NO SLOT — only whatever the student set themselves.
  if ((course.kind === "free" || course.kind === "none") && opts.manual && opts.manual.day) {
    out.push({
      day: +opts.manual.day, start: opts.manual.start, end: opts.manual.end,
      room, campus, optional: false, kind: "custom",
    });
  }

  return out;
}

/** True when the course has no time in the official sheet. */
export function isUnscheduled(course) {
  return !!course && (course.kind === "free" || course.kind === "none");
}

/**
 * The meetings the institute sheet gives, ignoring any student edit.
 * Used to pre-fill the time editor and to power "reset to official".
 */
export function officialMeetingsFor(course, opts = {}) {
  return meetingsFor(course, { ...opts, meetings: null, manual: null });
}

/** Course level digit (1–6) from the code, or 0. */
export function levelOf(code) {
  // NOTE: this file is emitted from a template literal — regex backslashes must
  // be written \\d in the generator or they are silently eaten (\d -> d).
  const m = String(code || "").match(/-(\d)/);
  return m ? +m[1] : 0;
}

export function prefixOf(code) {
  const m = String(code || "").match(/^([A-Za-z]+)/);
  return m ? m[1].toUpperCase() : "";
}

/** Faculty name for a course, "" when the sheet doesn't list one (IC rows). */
export function facultyOf(course) {
  return (course && course.faculty) || "";
}

/**
 * Filtered, ranked course search.
 * filter: { depts: ["CS"], levels: [2,3], campus: "N"|"S", query: "nigam", includeIC }
 *
 * Every filter applies whether or not there is a query — a level or campus chip
 * that stops working the moment you type is worse than no chip at all. The
 * query is tokenised, so "nigam data" and "data nigam" both find DS-313.
 */
export function searchCourses(filter = {}) {
  const raw = String(filter.query || "").trim().toLowerCase();
  const tokens = raw ? raw.split(/\s+/).filter(Boolean) : [];
  const depts = filter.depts && filter.depts.length ? new Set(filter.depts) : null;
  const levels = filter.levels && filter.levels.length ? new Set(filter.levels) : null;
  const campus = filter.campus || null;

  const pool = filter.includeIC === false ? COURSES : [...IC_COURSES, ...COURSES];
  const hits = [];

  for (const c of pool) {
    const pfx = prefixOf(c.code);
    if (depts && !depts.has(pfx)) continue;
    if (levels && !levels.has(levelOf(c.code))) continue;
    if (campus) {
      const cc = c.campus || campusOfRoom(c.room);
      if (cc !== campus) continue;
    }

    const code = c.code.toLowerCase();
    const name = String(c.name || "").toLowerCase();
    const fac = facultyOf(c).toLowerCase();

    if (tokens.length) {
      // Every token must appear somewhere — code, title or faculty.
      const hay = code + " " + name + " " + fac;
      if (!tokens.every(t => hay.includes(t))) continue;
    }

    let score = 0;
    if (tokens.length) {
      const first = tokens[0];
      if (code.startsWith(first)) score -= 100;
      else if (code.replace(/[^a-z0-9]/g, "").startsWith(first.replace(/[^a-z0-9]/g, ""))) score -= 90;
      else if (name.startsWith(first)) score -= 50;
      else if (fac.startsWith(first)) score -= 40;
      if (fac.includes(raw)) score -= 30;   // full faculty-name match ranks high
      if (depts && depts.has(pfx)) score -= 20;
    }
    hits.push({ c, score });
  }

  hits.sort((a, b) => a.score - b.score || a.c.code.localeCompare(b.c.code));
  return hits.map(h => h.c);
}

/** Branch name (free text) → BATCH_MAP entry, fuzzily. */
export function batchInfoFor(branch) {
  if (!branch) return null;
  const norm = s => String(s).toLowerCase().replace(/[^a-z]/g, "");
  const key = norm(branch);
  if (BATCH_MAP[key]) return BATCH_MAP[key];
  for (const [k, v] of Object.entries(BATCH_MAP)) {
    if (k.includes(key) || key.includes(k)) return v;
    for (const a of v.aliases || []) {
      const na = norm(a);
      if (na.includes(key) || key.includes(na)) return v;
    }
  }
  return null;
}
