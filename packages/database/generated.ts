
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "devices": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"document": NonNullable<Json>,"id": string,"owner_id": string,"revision": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"document": NonNullable<Json>,"id"?: string,"owner_id": string,"revision"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"document"?: NonNullable<Json>,"id"?: string,"owner_id"?: string,"revision"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"idempotency_keys": {
                  Row: {
                    "created_at": string,"fingerprint": string,"id": string,"owner_id": string,"result": NonNullable<Json>,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"fingerprint": string,"id": string,"owner_id": string,"result": NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"fingerprint"?: string,"id"?: string,"owner_id"?: string,"result"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"media_assets": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"document": NonNullable<Json>,"id": string,"owner_id": string,"revision": number,"updated_at": string,"uploaded": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"document": NonNullable<Json>,"id"?: string,"owner_id": string,"revision"?: number,"updated_at"?: string,"uploaded"?: boolean
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"document"?: NonNullable<Json>,"id"?: string,"owner_id"?: string,"revision"?: number,"updated_at"?: string,"uploaded"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"presets": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"document": NonNullable<Json>,"id": string,"owner_id": string,"revision": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"document": NonNullable<Json>,"id"?: string,"owner_id": string,"revision"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"document"?: NonNullable<Json>,"id"?: string,"owner_id"?: string,"revision"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"document": NonNullable<Json>,"id": string,"owner_id": string,"revision": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"document": NonNullable<Json>,"id"?: string,"owner_id": string,"revision"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"document"?: NonNullable<Json>,"id"?: string,"owner_id"?: string,"revision"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"project_assets": {
                  Row: {
                    "asset_id": string,"created_at": string,"id": string,"owner_id": string,"project_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "asset_id": string,"created_at"?: string,"id"?: string,"owner_id": string,"project_id": string,"updated_at"?: string
                  }
                  Update: {
                    "asset_id"?: string,"created_at"?: string,"id"?: string,"owner_id"?: string,"project_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_assets_owner_id_asset_id_fkey"
      columns: ["owner_id","asset_id"]
isOneToOne: false
      referencedRelation: "media_assets"
      referencedColumns: ["owner_id","id"]
    },{
      foreignKeyName: "project_assets_owner_id_project_id_fkey"
      columns: ["owner_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["owner_id","id"]
    }
                  ]
                },"project_members": {
                  Row: {
                    "created_at": string,"id": string,"project_id": string,"role": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"project_id": string,"role": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"project_id"?: string,"role"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_members_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"project_revisions": {
                  Row: {
                    "created_at": string,"document": NonNullable<Json>,"id": string,"owner_id": string,"project_id": string,"revision": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"document": NonNullable<Json>,"id"?: string,"owner_id": string,"project_id": string,"revision": number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"document"?: NonNullable<Json>,"id"?: string,"owner_id"?: string,"project_id"?: string,"revision"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_revisions_owner_id_project_id_fkey"
      columns: ["owner_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["owner_id","id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"document": NonNullable<Json>,"id": string,"owner_id": string,"revision": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"document": NonNullable<Json>,"id"?: string,"owner_id": string,"revision"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"document"?: NonNullable<Json>,"id"?: string,"owner_id"?: string,"revision"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"sync_changes": {
                  Row: {
                    "created_at": string,"cursor": number,"deleted": boolean,"document": Json | null,"id": string,"owner_id": string,"resource": string,"resource_id": string,"revision": number,"updated_at": string,"uploaded": boolean | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"cursor"?: never,"deleted": boolean,"document"?: Json | null,"id"?: string,"owner_id": string,"resource": string,"resource_id": string,"revision": number,"updated_at"?: string,"uploaded"?: boolean | null
                  }
                  Update: {
                    "created_at"?: string,"cursor"?: never,"deleted"?: boolean,"document"?: Json | null,"id"?: string,"owner_id"?: string,"resource"?: string,"resource_id"?: string,"revision"?: number,"updated_at"?: string,"uploaded"?: boolean | null
                  }
                  Relationships: [
                    
                  ]
                },"templates": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"document": NonNullable<Json>,"id": string,"owner_id": string,"revision": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"document": NonNullable<Json>,"id"?: string,"owner_id": string,"revision"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"document"?: NonNullable<Json>,"id"?: string,"owner_id"?: string,"revision"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"user_preferences": {
                  Row: {
                    "created_at": string,"deleted_at": string | null,"document": NonNullable<Json>,"id": string,"owner_id": string,"revision": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"deleted_at"?: string | null,"document": NonNullable<Json>,"id"?: string,"owner_id": string,"revision"?: number,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"deleted_at"?: string | null,"document"?: NonNullable<Json>,"id"?: string,"owner_id"?: string,"revision"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            [_ in never]: never
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
