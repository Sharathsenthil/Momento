# Project DriveLens — Private Google Drive Photo Management Platform

## 1. Project Overview

Build a modern, secure, responsive photo-management web application called **DriveLens**.

The application should allow users to connect their Google Drive accounts, link multiple folders, and browse their photos and videos through a Google Photos-style interface without uploading or importing them into Google Photos.

The application must support multiple user profiles. Each user can connect one or more Google accounts and link as many Google Drive folders as needed.

The application should read photos directly from Google Drive, extract their EXIF metadata, and organize them automatically by capture date, year, month, location, and other metadata.

The primary objective is to provide a private, independent photo-gallery experience while retaining Google Drive as the original cloud storage provider.

---

## 2. Core Requirements

- Multiple independent user profiles.
- Multiple Google accounts per user.
- Unlimited linked folders per user, subject to Google API quotas and storage permissions.
- Google Drive integration through OAuth 2.0.
- Automatic photo and video discovery.
- EXIF metadata extraction.
- Chronological photo timeline.
- Year-wise and month-wise navigation.
- GPS-based location browsing.
- Full-screen photo viewer.
- Albums and favorites.
- Search and advanced filtering.
- Incremental synchronization.
- Private user-specific galleries.
- Responsive desktop, tablet, and mobile interfaces.

---

## 3. Technology Stack

### Frontend
- React.js
- TypeScript
- Vite
- Tailwind CSS
- ShadcnUI
- React Router
- TanStack Query
- Lucide React icons
- Leaflet + OpenStreetMap (for location-based browsing)

### Backend
- Node.js
- Express.js
- TypeScript
- REST API architecture
- Google Drive API v3
- Google OAuth 2.0

### Database
- MongoDB
- Mongoose

### Metadata Processing
- ExifTool for EXIF extraction.
- Sharp for thumbnail generation and image processing.
- FFprobe for video metadata extraction where appropriate.

### Hosting
- Frontend: Vercel or Render.
- Backend: Render.
- Database: MongoDB Atlas.
- Background processing: Node.js worker or queue-based architecture.

Keep the architecture modular and suitable for future expansion.

---

## 4. User Authentication and Profile Management

Implement a complete user authentication system.

Each user must have an independent profile containing:

- User ID
- Display name
- Email address
- Profile picture
- Account creation date
- Connected Google accounts
- Linked Google Drive folders
- Gallery preferences
- Synchronization settings

### Authentication

Support:
- Email and password registration.
- Login and logout.
- Secure password hashing.
- Google OAuth authentication.
- Forgot password and password reset.

### Profile Management

Users should be able to:
- View their profile.
- Edit their display name.
- Change their profile picture.
- Manage connected Google accounts.
- Disconnect Google accounts.
- Manage linked Drive folders.
- View synchronization status.
- Delete their account and associated application metadata.

> Never expose one user's photos, metadata, or linked folders to another user.

---

## 5. Google Drive Integration

Integrate Google Drive API v3.

Users should be able to connect their Google accounts using OAuth 2.0.

Use the minimum necessary permissions. Prefer the `drive.file` scope only if it supports the required folder discovery and access model. If broader existing-folder access is necessary, evaluate `drive.readonly` and Google's restricted-scope verification requirements.

### Google Account Management

A user should be able to:

1. Connect a Google account.
2. View connected Google accounts.
3. Connect additional Google accounts.
4. Disconnect an account.
5. Reauthorize expired connections.

### Folder Management

Allow each user to link multiple Google Drive folders.

Example:

- User Profile: Sharath
  - Google Account 1
    - Personal Photos
    - Travel Photos
    - Family Photos
    - College Memories
  - Google Account 2
    - Work Events
    - Backup Photos
    - Other Collections

There should be no application-imposed fixed limit on the number of linked folders.

For each linked folder, store:

- Internal folder ID
- Google Drive folder ID
- Folder name
- Connected Google account ID
- Parent folder ID
- Date linked
- Last synchronization time
- Synchronization status
- Number of indexed images
- Number of indexed videos

### Folder Selection Interface

Implement a Google Drive folder picker.

Users should be able to:
- Browse their accessible Drive folders.
- Navigate parent and child folders.
- Select a folder.
- Link multiple folders.
- Rename the folder's display label within the application.
- Enable or disable synchronization.
- Unlink a folder without deleting original Drive files.

Do not expose private folders belonging to other users.

Avoid indexing the same physical Drive file multiple times when folder selections overlap.

---

## 6. Photo and Video Discovery

Automatically identify supported image and video files.

### Supported image formats

- JPEG / JPG
- PNG
- HEIC / HEIF
- WEBP
- TIFF
- BMP
- GIF
- RAW formats where supported

### Supported video formats

- MP4
- MOV
- AVI
- MKV
- M4V
- Other formats supported by the video metadata processor.

Retrieve the following Google Drive metadata:

- File ID
- File name
- MIME type
- File size
- Created time
- Modified time
- Parent folder ID
- Thumbnail information
- Web content availability

The application must not modify or delete original files in Google Drive.

---

## 7. EXIF Metadata Extraction

This is one of the most important components.

Extract metadata from the original image files wherever available.

### Metadata fields

- `DateTimeOriginal`
- `CreateDate`
- `ModifyDate`
- `GPSLatitude`
- `GPSLongitude`
- `GPSAltitude`
- `Make`
- `Model`
- `LensModel`
- `Orientation`
- `ImageWidth`
- `ImageHeight`
- `ExposureTime`
- `FNumber`
- `ISO`
- `FocalLength`

### Date Selection Logic

Use the following priority:

1. EXIF `DateTimeOriginal`.
2. EXIF `CreateDate`.
3. Other reliable embedded capture timestamps.
4. Google Drive `createdTime` as a fallback.

Do not use the file's modified date as the capture date unless no better information exists and it is explicitly identified as a fallback.

Store:
- Capture date.
- Capture time.
- Original timezone or offset if available.
- Date source.
- Whether the date is estimated or exact.

Handle missing and malformed EXIF metadata gracefully.

Never silently assume that file creation time is the original photo capture time.

### GPS Processing

Extract GPS coordinates and convert them into readable locations using reverse geocoding.

Display:
- Country
- State
- City
- Location name
- GPS coordinates

Use a caching mechanism for reverse-geocoding results.

Do not send photos to external geocoding services. Only send coordinates when required.

---

## 8. Photo Timeline Interface

Create a Google Photos-inspired timeline.

This should be the primary application screen.

### Timeline Organization

Automatically group photos by:

`Year → Month → Day → Photo Grid`

Example:
- 2026: December, November, October
- 2025: December, November, October
- 2024: December, November, October

Each month should display photo thumbnails grouped by their actual capture date.

### Timeline Features

- Chronological sorting.
- Newest first and oldest first.
- Sticky year/month navigation.
- Jump to a particular year.
- Jump to a particular month.
- Infinite scrolling or virtualized rendering.
- Lazy-loaded thumbnails.
- Responsive masonry or justified photo grid.
- Video thumbnails with playback indicators.
- Smooth scrolling.
- Loading placeholders.

When the user selects a year, navigate directly to that year's photos.

When the user selects a month, scroll to that month's section.

Do not load every original photo into memory.

---

## 9. Multiple Gallery Views

Provide different browsing modes:

- **A. Timeline View**: Chronological browsing by capture date.
- **B. Album View**: Display user-created albums.
- **C. Folder View**: Browse photos according to linked Google Drive folders.
- **D. Location View**: Display photos grouped by GPS location.
- **E. Favorites View**: Display favorited photos.
- **F. Recently Added**: Display recently discovered or indexed files, separately from capture-date ordering.
- **G. Videos View**: Display only video files.

All views must respect the selected user profile and its linked accounts/folders.

---

## 10. Search and Filtering

Implement a powerful search interface.

Allow searching by:

- File name.
- Year.
- Month.
- Capture date.
- Date range.
- Location.
- Country.
- City.
- Camera manufacturer.
- Camera model.
- File format.
- Folder.
- Image or video.
- Favorites.

Example searches:
- Photos from January 2025.
- Photos captured in Bangalore.
- Photos from iPhone 17.
- Videos from 2024.
- Photos between 10 June 2025 and 20 June 2025.
- Photos from a particular linked folder.

Provide filter combinations.

---

## 11. Full-Screen Photo Viewer

When the user selects a photo, open a full-screen viewer.

Features:
- High-resolution image display.
- Previous and next navigation.
- Zoom in and zoom out.
- Fit-to-screen.
- Original resolution option.
- Download original.
- Favorite/unfavorite.
- View EXIF information.
- View GPS location.
- View linked Google Drive folder.
- Open original file in Google Drive.
- Keyboard navigation.

Display a metadata information panel beside the image.

Example:
- **File**: `IMG_20261201.jpg`
- **Captured**: 01 December 2026, 10:45 AM
- **Camera**: iPhone 17
- **Resolution**: 4032 × 3024
- **Location**: Bangalore, Karnataka
- **Folder**: Personal Photos

---

## 12. Location-Based Browsing

Create an interactive map interface.

Use **Leaflet** with **OpenStreetMap**.

Display photo markers based on GPS coordinates.

Features:
- Cluster nearby photo markers.
- Select a marker to view photos from that location.
- Filter locations by year.
- Filter locations by date range.
- Display location names.
- Display photo counts by location.

If GPS metadata is missing, do not invent a location.

---

## 13. Albums and Favorites

Allow users to create virtual albums.

Examples: Family, Friends, College, Trips, Birthdays, Special Memories.

An album should reference existing Google Drive files rather than copying the original files.

Users should be able to:
- Create albums.
- Rename albums.
- Delete albums.
- Add and remove photos.
- Reorder album contents.
- Mark photos as favorites.

Album membership and favorites should be stored in MongoDB.

---

## 14. Synchronization Engine

Build a reliable background synchronization system.

### Initial Synchronization

When a folder is linked:
1. Retrieve the folder's contents.
2. Paginate through Drive API results.
3. Identify supported image and video files.
4. Extract metadata.
5. Generate or retrieve thumbnails.
6. Store file metadata in MongoDB.
7. Mark the folder synchronization as complete.

### Incremental Synchronization

On subsequent scans:
- Detect newly uploaded files.
- Detect modified files.
- Detect renamed files.
- Detect deleted or inaccessible files.
- Update metadata where necessary.
- Avoid processing unchanged files.

Use Google Drive Changes API where practical.

Use page tokens and persisted synchronization checkpoints.

Implement retries, exponential backoff and quota-aware processing.

The synchronization process must not block the frontend.

Display:
- Synchronization progress.
- Total files discovered.
- Files processed.
- Failed files.
- Last synchronization time.
- Current synchronization status.

Provide a manual synchronization button.

Do not repeatedly download all original photos during every synchronization.

---

## 15. Database Architecture

Use MongoDB with appropriate indexes.

Suggested collections:
- `users`: User profile and authentication information.
- `googleAccounts`: Connected Google account information and encrypted OAuth credentials.
- `linkedFolders`: Google Drive folders linked by users.
- `mediaFiles`: Indexed image and video metadata.
- `albums`: User-created albums.
- `albumItems`: Album-to-photo relationships.
- `favorites`: Favorite media references.
- `syncJobs`: Synchronization job history and progress.
- `locationCache`: Cached reverse-geocoding information.

### Example Media Document

```json
{
  "userId": "USER_ID",
  "googleAccountId": "ACCOUNT_ID",
  "driveFileId": "DRIVE_FILE_ID",
  "fileName": "IMG_20261201.jpg",
  "mimeType": "image/jpeg",
  "fileSize": 2500000,
  "captureDate": "2026-12-01T10:45:00Z",
  "captureDateSource": "EXIF_DateTimeOriginal",
  "gps": {
    "latitude": 12.9716,
    "longitude": 77.5946
  },
  "camera": {
    "make": "Apple",
    "model": "iPhone 17"
  },
  "width": 4032,
  "height": 3024,
  "folderIds": ["FOLDER_ID"],
  "isFavorite": false,
  "indexedAt": "2026-12-03T00:00:00Z"
}
```

---

## 16. UI/UX Design Requirements

Build a clean, modern photo-management interface inspired by Google Photos, Apple Photos, and Immich.

### Main Layout

**Left sidebar:**
- All Photos
- Timeline
- Albums
- Favorites
- Locations
- Videos
- Folders
- Connected Accounts
- Settings

**Top navigation:**
- Global search
- Profile selector
- Synchronization status
- Settings

**Main content:**
- Year/month timeline
- Photo grid
- Date labels
- Responsive layout

### Design Style
- Minimal interface, modern typography, rounded image thumbnails, neutral backgrounds, consistent spacing, subtle transitions.
- Light and dark modes.
- Desktop-first but fully responsive.
- Avoid excessive animations and unnecessary visual elements.

---

## 17. Privacy and Security

Privacy is a fundamental requirement.

Implement:
- Strict user-level data isolation.
- Secure Google OAuth.
- Encrypted OAuth refresh tokens.
- HTTP-only secure session cookies.
- CSRF protection.
- Rate limiting.
- Input validation.
- Backend authorization middleware.
- Secure API endpoints.
- HTTPS.
- Environment-variable-based secrets.
- Audit logging for sensitive operations.

Rules:
- Never expose OAuth access tokens or refresh tokens to React.
- Never make Google Drive folders publicly accessible.
- Do not share photo URLs or private metadata between users.
- Use short-lived access mechanisms for private media delivery.
- Provide a disconnect-account option that revokes access where supported and removes stored credentials.
- Account deletion should remove application metadata and credentials. It must never delete original Google Drive photos unless a separate, explicit deletion feature is deliberately implemented.

---

## 18. Performance Requirements

The application must support thousands or tens of thousands of photos.

Implement:
- Database indexing.
- Virtualized photo grids.
- Pagination.
- Lazy loading.
- Thumbnail caching.
- Background metadata processing.
- Batch API operations where supported.
- Incremental synchronization.
- Efficient date-range queries.
- Deduplication based on Google Drive file IDs.
- Efficient handling of overlapping linked folders.

Do not load full-resolution images for timeline thumbnails. Use thumbnails for the grid and original files only in the viewer.

---

## 19. Important Architectural Decisions

1. Google Drive remains the source of truth for original files.
2. MongoDB stores searchable metadata and application-specific information.
3. Photos must not be duplicated into a separate cloud storage bucket.
4. Multiple Google accounts must be supported per user.
5. Multiple linked folders must be supported per account.
6. A physical Drive file must appear only once in the user's combined gallery, even if multiple linked folders reference it.
7. The gallery must remain independent of Google Photos.
8. Missing EXIF information must be handled without crashing.
9. The application must work with private Google Drive folders.
10. All synchronization must be resumable.

---

## 20. Development Phases

### Phase 1 — Foundation
- React frontend, Node.js backend, MongoDB connection, User authentication, Profile management, Google OAuth.

### Phase 2 — Drive Integration
- Connect Google Drive, Browse folders, Link multiple folders, Retrieve file metadata, Handle multiple Google accounts.

### Phase 3 — Photo Indexing
- Discover images and videos, Extract EXIF metadata, Generate thumbnails, Store metadata in MongoDB, Deduplicate files.

### Phase 4 — Timeline Gallery
- Year/month/day organization, Responsive photo grid, Full-screen viewer, Keyboard navigation, Search and filtering.

### Phase 5 — Advanced Features
- GPS map, Albums, Favorites, Video support, Advanced metadata search.

### Phase 6 — Synchronization and Optimization
- Incremental scanning, Google Drive Changes API, Background workers, Retry handling, Performance optimization.

### Phase 7 — Deployment and Security
- Production configuration, OAuth production setup, Secure deployment, Database backup, Testing and monitoring.

---

## 21. Expected Deliverables

1. Complete frontend source code.
2. Complete backend source code.
3. MongoDB schemas and indexes.
4. Google OAuth integration.
5. Google Drive integration.
6. EXIF metadata extraction module.
7. Synchronization worker.
8. Responsive UI.
9. Environment variable template.
10. Installation instructions.
11. Local development instructions.
12. Deployment instructions.
13. Security documentation.
14. Testing instructions.
